import { createReadStream, promises as fs } from 'node:fs'
import { createInterface } from 'node:readline'
import { basename, join } from 'node:path'
import type { Session } from '../../shared/types.js'
import { CODEX_SESSIONS_DIR } from '../paths.js'
import { loadSessionMeta } from '../store.js'
import { titleFromPrompt } from '../title-from-prompt.js'
import type { ProviderProjectInfo, SessionStore } from './types.js'

interface CodexHead {
  /** Session id — from session_meta.payload.id, falls back to UUID at end of filename. */
  id: string
  filePath: string
  cwd: string | null
  title: string
  preview: string
  createdAt: number
  updatedAt: number
}

interface Cached {
  mtimeMs: number
  head: CodexHead
}

const cache = new Map<string, Cached>()
const HEADS_MEMO_TTL_MS = 1500
let headsMemo: { at: number; heads: CodexHead[] } | null = null
let headsScan: Promise<CodexHead[]> | null = null

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
}

/** Walk YYYY/MM/DD subdirs collecting all jsonl session files. */
async function findAllSessionFiles(): Promise<string[]> {
  const out = new Set<string>()
  const years = await safeReaddir(CODEX_SESSIONS_DIR)
  for (const y of years) {
    if (!/^\d{4}$/.test(y)) continue
    const months = await safeReaddir(join(CODEX_SESSIONS_DIR, y))
    for (const m of months) {
      if (!/^\d{2}$/.test(m)) continue
      const days = await safeReaddir(join(CODEX_SESSIONS_DIR, y, m))
      for (const d of days) {
        if (!/^\d{2}$/.test(d)) continue
        const files = await safeReaddir(join(CODEX_SESSIONS_DIR, y, m, d))
        for (const f of files) {
          if (f.endsWith('.jsonl'))
            out.add(join(CODEX_SESSIONS_DIR, y, m, d, f))
        }
      }
    }
  }
  return Array.from(out)
}

export function uuidFromFilename(file: string): string {
  // rollout-2025-10-07T15-00-04-<uuid>.jsonl
  const name = basename(file).replace(/\.jsonl$/, '')
  const match = name.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i,
  )
  return match ? match[1] : name
}

export function extractTextFromContent(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    let fallback: string | null = null
    for (const block of content) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>
        const text = typeof b.text === 'string' ? b.text : null
        if (!text) continue
        if (!looksLikeEnvContext(text)) return text
        fallback ??= text
      }
    }
    return fallback
  }
  return null
}

function truncate(raw: string): string {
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

/** Codex sometimes wraps the user prompt in a env-context block — skip those. */
export function looksLikeEnvContext(text: string): boolean {
  return text.startsWith('<environment_context>') || text.startsWith('<user_instructions>')
}

async function readHead(filePath: string): Promise<CodexHead> {
  const stat = await fs.stat(filePath)
  let id = uuidFromFilename(filePath)
  let cwd: string | null = null
  let title = ''
  let preview = ''
  let createdAt = stat.birthtimeMs || stat.mtimeMs
  let foundUserMessage = false
  let lines = 0

  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })

  try {
    for await (const line of rl) {
      lines++
      if (!line.trim()) continue
      let evt: unknown
      try {
        evt = JSON.parse(line)
      } catch {
        continue
      }
      const e = evt as Record<string, unknown>
      if (typeof e.timestamp === 'string') {
        const t = Date.parse(e.timestamp)
        if (!Number.isNaN(t) && t < createdAt) createdAt = t
      }
      const payload = (e.payload as Record<string, unknown>) ?? {}
      if (e.type === 'session_meta') {
        if (typeof payload.id === 'string') id = payload.id
        if (typeof payload.cwd === 'string') cwd = payload.cwd
      }
      if (!foundUserMessage && e.type === 'response_item') {
        if (payload.role === 'user') {
          const text = extractTextFromContent(payload.content)
          if (text && !looksLikeEnvContext(text)) {
            title = titleFromPrompt(text)
            preview = truncate(text)
            foundUserMessage = true
          }
        }
      }
      if (foundUserMessage && cwd != null) break
      if (lines > 200) break
    }
  } finally {
    rl.close()
    stream.destroy()
  }

  if (!title) title = fallbackTitle(stat.birthtimeMs || stat.mtimeMs)
  if (!preview) preview = title
  return {
    id,
    filePath,
    cwd,
    title,
    preview,
    createdAt,
    updatedAt: stat.mtimeMs,
  }
}

async function getHead(filePath: string): Promise<CodexHead | null> {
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

export function invalidateCodexCache(): void {
  cache.clear()
  headsMemo = null
  headsScan = null
}

/** Watcher-path invalidation — see invalidateClaudeMemo for rationale. */
export function invalidateCodexMemo(): void {
  headsMemo = null
  headsScan = null
}

async function collectHeads(): Promise<CodexHead[]> {
  const now = Date.now()
  if (headsMemo && now - headsMemo.at < HEADS_MEMO_TTL_MS) return headsMemo.heads
  if (headsScan) return headsScan

  headsScan = (async () => {
    const files = await findAllSessionFiles()
    const heads: CodexHead[] = []
    for (const file of files) {
      const head = await getHead(file)
      if (head && head.cwd) heads.push(head)
    }
    headsMemo = { at: Date.now(), heads }
    return heads
  })()
  try {
    return await headsScan
  } finally {
    headsScan = null
  }
}

export class CodexStore implements SessionStore {
  readonly provider = 'codex' as const

  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(CODEX_SESSIONS_DIR)
      return true
    } catch {
      return false
    }
  }

  async listProjectInfos(): Promise<ProviderProjectInfo[]> {
    const byPath = new Map<string, ProviderProjectInfo>()
    for (const head of await collectHeads()) {
      const cwd = head.cwd
      if (!cwd) continue
      const meta = await loadSessionMeta('codex', head.id)
      if (meta.trashedAt) continue
      const existing = byPath.get(cwd)
      if (existing) {
        existing.sessionCount++
        if (head.updatedAt > existing.lastActivity)
          existing.lastActivity = head.updatedAt
      } else {
        byPath.set(cwd, {
          path: cwd,
          sessionCount: 1,
          lastActivity: head.updatedAt,
        })
      }
    }
    return Array.from(byPath.values())
  }

  async listSessions(projectPath: string): Promise<Session[]> {
    const seenIds = new Set<string>()
    const out: Session[] = []
    for (const head of await collectHeads()) {
      if (head.cwd !== projectPath) continue
      // Defensive dedup: never emit the same session id twice, even if
      // codex has multiple rollout files referencing the same session.
      if (seenIds.has(head.id)) continue
      seenIds.add(head.id)
      const meta = await loadSessionMeta('codex', head.id)
      out.push({
        id: head.id,
        provider: 'codex',
        projectId: projectPath,
        title: meta.customTitle ?? head.title,
        preview: head.preview,
        archived: meta.archived ?? false,
        createdAt: head.createdAt,
        updatedAt: head.updatedAt,
        readAt: meta.readAt,
        pinned: meta.pinned,
        trashedAt: meta.trashedAt,
      })
    }
    return out
  }

  async deleteSession(sessionId: string): Promise<void> {
    const files = await findAllSessionFiles()
    for (const file of files) {
      const head = await getHead(file)
      if (head && head.id === sessionId) {
        try {
          await fs.unlink(file)
          cache.delete(file)
          headsMemo = null
        } catch {
          /* ignore */
        }
        return
      }
    }
  }

  async searchSessions(
    projectPath: string,
    query: string,
  ): Promise<{ session: Session; snippet: string }[]> {
    const files = await findAllSessionFiles()
    const out: { session: Session; snippet: string }[] = []
    const seenIds = new Set<string>()
    for (const file of files) {
      const head = await getHead(file)
      if (!head || head.cwd !== projectPath || seenIds.has(head.id)) continue
      const snippet = await findSnippet(file, query)
      if (!snippet) continue
      seenIds.add(head.id)
      const meta = await loadSessionMeta('codex', head.id)
      out.push({
        session: {
          id: head.id,
          provider: 'codex',
          projectId: projectPath,
          title: meta.customTitle ?? head.title,
          preview: head.preview,
          archived: meta.archived ?? false,
          createdAt: head.createdAt,
          updatedAt: head.updatedAt,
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
      const payload = (e.payload as Record<string, unknown>) ?? {}
      const text = extractTextFromContent(payload.content)
      if (text && !looksLikeEnvContext(text) && text.toLowerCase().includes(query)) {
        return truncate(text)
      }
    }
  } finally {
    rl.close()
    stream.destroy()
  }
  return null
}
