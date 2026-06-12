import { createReadStream, promises as fs } from 'node:fs'
import { createInterface } from 'node:readline'
import { basename, join } from 'node:path'
import type { Session } from '../../shared/types.js'
import { isSafeSessionId } from '../ids.js'
import { CLAUDE_PROJECTS_DIR } from '../paths.js'
import { loadSessionMeta } from '../store.js'
import { titleFromPrompt } from '../title-from-prompt.js'
import type { ProviderProjectInfo, SessionStore } from './types.js'

interface SessionHead {
  id: string
  filePath: string
  cwd: string | null
  title: string
  preview: string
  createdAt: number
  /** Timestamp of the most recent meaningful message — NOT the file's mtime.
   *  Claude touches the jsonl on resume even without input, so we can't
   *  trust mtime as "last activity". */
  lastActivityAt: number
}

interface Cached {
  mtimeMs: number
  head: SessionHead
}

const cache = new Map<string, Cached>()

/**
 * Short-lived memo of the full head scan, keyed by projects dir. listProjects()
 * and every per-project listSessions() call collectHeads(); on app load that's
 * a burst of calls that would each re-walk all project dirs. The memo collapses
 * a burst into one walk. It's invalidated immediately on any FS change (via the
 * watcher → invalidateClaudeCache) and otherwise expires after a short TTL, so
 * staleness is bounded to HEADS_MEMO_TTL_MS at worst.
 */
const HEADS_MEMO_TTL_MS = 1500
let headsMemo: { dir: string; at: number; heads: SessionHead[] } | null = null
let headsScan: Promise<SessionHead[]> | null = null

export function invalidateClaudeCache(): void {
  cache.clear()
  headsMemo = null
  headsScan = null
}

/**
 * Watcher-path invalidation: drop only the heads memo. The per-file cache is
 * mtime-validated on every read (getHead) and self-evicts deleted files, so
 * clearing it would just force a full re-read of every session jsonl after
 * each write burst.
 */
export function invalidateClaudeMemo(): void {
  headsMemo = null
  headsScan = null
}

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
}

async function readHead(filePath: string): Promise<SessionHead> {
  const id = basename(filePath).replace(/\.jsonl$/, '')
  const stat = await fs.stat(filePath)
  let cwd: string | null = null
  let title = ''
  let preview = ''
  let createdAt = stat.birthtimeMs || stat.mtimeMs
  let lastActivityAt = 0
  let foundTitle = false

  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })

  try {
    for await (const line of rl) {
      if (!line.trim()) continue
      let evt: unknown
      try {
        evt = JSON.parse(line)
      } catch {
        continue
      }
      const e = evt as Record<string, unknown>
      if (cwd == null && typeof e.cwd === 'string') cwd = e.cwd
      const tsStr = typeof e.timestamp === 'string' ? e.timestamp : null
      const ts = tsStr ? Date.parse(tsStr) : NaN
      if (!Number.isNaN(ts) && ts < createdAt) createdAt = ts

      if (typeof e.message === 'object' && e.message !== null) {
        const msg = e.message as Record<string, unknown>
        const role = msg.role
        if (role === 'user' || role === 'assistant') {
          const text = extractText(msg.content)
          const meaningful =
            role === 'assistant' || (!!text && !isMetaMessage(text))
          if (meaningful && !Number.isNaN(ts) && ts > lastActivityAt)
            lastActivityAt = ts
        }
        if (e.type === 'user' && role === 'user') {
          const text = extractText(msg.content)
          if (text && !isMetaMessage(text)) {
            if (!foundTitle) {
              title = titleFromPrompt(text)
              foundTitle = true
            }
            preview = truncateTitle(text)
          }
        }
      }
    }
  } finally {
    rl.close()
    stream.destroy()
  }

  if (!title) title = fallbackTitle(stat.birthtimeMs || stat.mtimeMs)
  if (!preview) preview = title
  // Fall back to createdAt if we never found meaningful activity (rare — should
  // already have been filtered out by the no-cwd check downstream).
  if (lastActivityAt === 0) lastActivityAt = createdAt

  return { id, filePath, cwd, title, preview, createdAt, lastActivityAt }
}

async function getHead(filePath: string): Promise<SessionHead | null> {
  let stat
  try {
    stat = await fs.stat(filePath)
  } catch {
    cache.delete(filePath)
    return null
  }
  const cached = cache.get(filePath)
  if (cached && cached.mtimeMs === stat.mtimeMs) return cached.head
  try {
    const head = await readHead(filePath)
    cache.set(filePath, { mtimeMs: stat.mtimeMs, head })
    return head
  } catch {
    return null
  }
}

export function extractText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>
        if (typeof b.text === 'string') return b.text
      }
    }
  }
  return null
}

/** Skip Claude-prepended meta blocks when deriving titles + activity. */
export function isMetaMessage(text: string): boolean {
  const t = text.trimStart()
  return (
    t.startsWith('<local-command-') ||
    t.startsWith('<command-name>') ||
    t.startsWith('<command-message>') ||
    t.startsWith('Caveat: ') ||
    t.startsWith('<system-reminder>')
  )
}

export function truncateTitle(raw: string): string {
  const oneLine = raw.replace(/\s+/g, ' ').trim()
  return oneLine.length > 80 ? oneLine.slice(0, 77) + '…' : oneLine
}

function fallbackTitle(ms: number): string {
  return `Session · ${new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`
}

async function listSessionFiles(projectDir: string): Promise<string[]> {
  return (await safeReaddir(projectDir))
    .filter((n) => n.endsWith('.jsonl'))
    .map((n) => join(projectDir, n))
}

export class ClaudeStore implements SessionStore {
  readonly provider = 'claude' as const
  private readonly projectsDir: string

  /** `projectsDir` is injectable for tests; defaults to ~/.claude/projects. */
  constructor(projectsDir: string = CLAUDE_PROJECTS_DIR) {
    this.projectsDir = projectsDir
  }

  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(this.projectsDir)
      return true
    } catch {
      return false
    }
  }

  /**
   * Walk every Claude project directory and return the head of each session
   * file that has a resolvable `cwd`. This is the single source of truth for
   * both project counts and session lists — keying off the real `cwd` inside
   * the file rather than the (lossy, non-reversible) directory name. Claude
   * collapses `/`, `_`, and `.` all to `-` in its dir names, so re-encoding a
   * path to find its directory cannot be done reliably.
   */
  private async collectHeads(): Promise<SessionHead[]> {
    const now = Date.now()
    if (
      headsMemo &&
      headsMemo.dir === this.projectsDir &&
      now - headsMemo.at < HEADS_MEMO_TTL_MS
    ) {
      return headsMemo.heads
    }
    if (headsScan) return headsScan

    headsScan = (async () => {
      const entries = await safeReaddir(this.projectsDir)
      const heads: SessionHead[] = []
      for (const entry of entries) {
        const dir = join(this.projectsDir, entry)
        let stat
        try {
          stat = await fs.stat(dir)
        } catch {
          continue
        }
        if (!stat.isDirectory()) continue
        for (const file of await listSessionFiles(dir)) {
          const head = await getHead(file)
          if (head && head.cwd) heads.push(head)
        }
      }
      headsMemo = { dir: this.projectsDir, at: Date.now(), heads }
      return heads
    })()
    try {
      return await headsScan
    } finally {
      headsScan = null
    }
  }

  async listProjectInfos(): Promise<ProviderProjectInfo[]> {
    const byPath = new Map<string, ProviderProjectInfo>()
    for (const head of await this.collectHeads()) {
      const cwd = head.cwd as string
      const meta = await loadSessionMeta('claude', head.id)
      if (meta.trashedAt) continue
      const existing = byPath.get(cwd)
      if (existing) {
        existing.sessionCount++
        if (head.lastActivityAt > existing.lastActivity)
          existing.lastActivity = head.lastActivityAt
      } else {
        byPath.set(cwd, {
          path: cwd,
          sessionCount: 1,
          lastActivity: head.lastActivityAt,
        })
      }
    }
    return Array.from(byPath.values())
  }

  async listSessions(projectPath: string): Promise<Session[]> {
    const out: Session[] = []
    for (const head of await this.collectHeads()) {
      if (head.cwd !== projectPath) continue
      const meta = await loadSessionMeta('claude', head.id)
      out.push({
        id: head.id,
        provider: 'claude',
        projectId: projectPath,
        title: meta.customTitle ?? head.title,
        preview: head.preview,
        archived: meta.archived ?? false,
        createdAt: head.createdAt,
        updatedAt: head.lastActivityAt,
        readAt: meta.readAt,
        pinned: meta.pinned,
        trashedAt: meta.trashedAt,
      })
    }
    return out
  }

  async deleteSession(sessionId: string): Promise<void> {
    // Guard against path traversal — sessionId is interpolated into a path.
    if (!isSafeSessionId(sessionId)) return
    const entries = await safeReaddir(this.projectsDir)
    for (const entry of entries) {
      const file = join(this.projectsDir, entry, `${sessionId}.jsonl`)
      try {
        await fs.unlink(file)
        cache.delete(file)
        // Drop the heads memo too, or the deleted session can reappear in
        // listings for up to the memo TTL.
        headsMemo = null
        headsScan = null
        return
      } catch {
        /* not here */
      }
    }
  }

  async searchSessions(
    projectPath: string,
    query: string,
  ): Promise<{ session: Session; snippet: string }[]> {
    const out: { session: Session; snippet: string }[] = []
    for (const head of await this.collectHeads()) {
      if (head.cwd !== projectPath) continue
      const snippet = await findSnippet(head.filePath, query)
      if (!snippet) continue
      const meta = await loadSessionMeta('claude', head.id)
      out.push({
        session: {
          id: head.id,
          provider: 'claude',
          projectId: projectPath,
          title: meta.customTitle ?? head.title,
          preview: head.preview,
          archived: meta.archived ?? false,
          createdAt: head.createdAt,
          updatedAt: head.lastActivityAt,
        },
        snippet,
      })
    }
    return out
  }
}

async function findSnippet(filePath: string, query: string): Promise<string | null> {
  const stat = await fs.stat(filePath).catch(() => null)
  if (!stat || stat.size > 12 * 1024 * 1024) return null
  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })
  try {
    for await (const line of rl) {
      if (!line.toLowerCase().includes(query)) continue
      let evt: unknown
      try {
        evt = JSON.parse(line)
      } catch {
        continue
      }
      const e = evt as Record<string, unknown>
      const msg = e.message as Record<string, unknown> | undefined
      const text = msg ? extractText(msg.content) : null
      if (text && !isMetaMessage(text) && text.toLowerCase().includes(query)) {
        return truncateTitle(text)
      }
    }
  } finally {
    rl.close()
    stream.destroy()
  }
  return null
}
