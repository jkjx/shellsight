import { basename } from 'node:path'
import type { BuiltInProvider, Project, Session } from '../../shared/types.js'
import {
  listShellSessions,
  loadProjects,
  loadSettings,
  loadUnreadBaseline,
} from '../store.js'
import { ClaudeStore } from './claude.js'
import { CodexStore } from './codex.js'
import { OpenCodeStore } from './opencode.js'
import { KiloStore } from './kilo.js'
import type { SessionStore } from './types.js'

export const claudeStore = new ClaudeStore()
export const codexStore = new CodexStore()
export const opencodeStore = new OpenCodeStore()
export const kiloStore = new KiloStore()

const stores: SessionStore[] = [
  claudeStore,
  codexStore,
  opencodeStore,
  kiloStore,
]

async function activeStores(): Promise<SessionStore[]> {
  const settings = await loadSettings()
  const disabled = new Set<BuiltInProvider>(
    settings.disabledBuiltInProviders ?? [],
  )
  return stores.filter(
    (store) => !disabled.has(store.provider as BuiltInProvider),
  )
}

function emptySessionCounts(): Record<string, number> {
  return { claude: 0, codex: 0, opencode: 0, kilo: 0, shell: 0 }
}

function storeFor(provider: string): SessionStore | undefined {
  return stores.find((s) => s.provider === provider)
}

export { storeFor, stores }

/**
 * Merge per-provider project infos with user-added projects from
 * ~/.shellsight/projects.json into a unified Project[].
 */
export async function listProjects(): Promise<Project[]> {
  const [shellsight, settings, enabledStores] = await Promise.all([
    loadProjects(),
    loadSettings(),
    activeStores(),
  ])
  const shellSessions = (settings.disabledBuiltInProviders ?? []).includes(
    'shell',
  )
    ? []
    : await listShellSessions()
  const byPath = new Map<string, Project>()

  // Start with explicitly-added projects (so they show even with 0 sessions).
  for (const [path, meta] of Object.entries(shellsight.projects)) {
    byPath.set(path, {
      id: path,
      path,
      name: meta.name ?? (basename(path) || path),
      archived: meta.archived ?? false,
      expanded: meta.expanded ?? false,
      sessions: emptySessionCounts(),
      lastActivity: meta.addedAt,
    })
  }

  const infosByProvider = await Promise.all(
    enabledStores.map(async (store) => {
      if (!(await store.isAvailable())) return []
      try {
        return await store.listProjectInfos()
      } catch {
        return []
      }
    }),
  )
  for (let i = 0; i < enabledStores.length; i++) {
    const store = enabledStores[i]
    const infos = infosByProvider[i]
    for (const info of infos) {
      const existing = byPath.get(info.path)
      if (existing) {
        existing.sessions[store.provider] =
          (existing.sessions[store.provider] ?? 0) + info.sessionCount
        if (info.lastActivity > existing.lastActivity)
          existing.lastActivity = info.lastActivity
      } else {
        const meta = shellsight.projects[info.path]
        byPath.set(info.path, {
          id: info.path,
          path: info.path,
          name: meta?.name ?? (basename(info.path) || info.path),
          archived: meta?.archived ?? false,
          expanded: meta?.expanded ?? false,
          sessions: { ...emptySessionCounts(), [store.provider]: info.sessionCount },
          lastActivity: info.lastActivity,
        })
      }
    }
  }

  for (const session of shellSessions) {
    if (session.trashedAt) continue
    const existing = byPath.get(session.projectId)
    if (existing) {
      if (!session.archived)
        existing.sessions.shell = (existing.sessions.shell ?? 0) + 1
      if (session.updatedAt > existing.lastActivity)
        existing.lastActivity = session.updatedAt
    } else {
      const meta = shellsight.projects[session.projectId]
      byPath.set(session.projectId, {
        id: session.projectId,
        path: session.projectId,
        name: meta?.name ?? (basename(session.projectId) || session.projectId),
        archived: meta?.archived ?? false,
        expanded: meta?.expanded ?? false,
        sessions: { ...emptySessionCounts(), shell: session.archived ? 0 : 1 },
        lastActivity: session.updatedAt,
      })
    }
  }

  // Order: explicit user order first (asc), then unordered projects by recency.
  const orders = new Map<string, number>()
  for (const [path, meta] of Object.entries(shellsight.projects)) {
    if (typeof meta.order === 'number') orders.set(path, meta.order)
  }
  return sortProjects(Array.from(byPath.values()), orders)
}

/**
 * Sort projects: those with an explicit user-defined `order` come first
 * (ascending), followed by the rest sorted by most-recent activity.
 * Pure — `orders` maps project id → its order value (absent = unordered).
 */
export function sortProjects(
  projects: Project[],
  orders: Map<string, number>,
): Project[] {
  return [...projects].sort((a, b) => {
    const oa = orders.get(a.id)
    const ob = orders.get(b.id)
    if (oa != null && ob != null) return oa - ob
    if (oa != null) return -1
    if (ob != null) return 1
    // Default (no manual order): alphabetical by name, case-insensitive.
    // NOT by recency — otherwise folders reshuffle whenever a session updates.
    const an = a.name.toLowerCase()
    const bn = b.name.toLowerCase()
    if (an !== bn) return an < bn ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export async function listSessions(projectPath: string): Promise<Session[]> {
  const [settings, enabledStores] = await Promise.all([
    loadSettings(),
    activeStores(),
  ])
  const [shellSessions, providerSessions] = await Promise.all([
    (settings.disabledBuiltInProviders ?? []).includes('shell')
      ? []
      : listShellSessions(projectPath),
    Promise.all(
      enabledStores.map(async (store) => {
        if (!(await store.isAvailable())) return []
        try {
          return await store.listSessions(projectPath)
        } catch {
          return []
        }
      }),
    ),
  ])
  const all: Session[] = shellSessions.filter((s) => !s.trashedAt)
  const seen = new Set<string>() // dedup by provider+id across all stores
  for (const s of all) seen.add(`${s.provider}:${s.id}`)
  for (const sessions of providerSessions) {
    for (const s of sessions) {
      // Every store already resolves trashedAt from session meta — no need to
      // re-read the meta file per session here.
      if (s.trashedAt) continue
      const key = `${s.provider}:${s.id}`
      if (seen.has(key)) continue
      seen.add(key)
      all.push(s)
    }
  }
  all.sort((a, b) => b.updatedAt - a.updatedAt)
  // Default readAt to the first-run baseline so pre-existing sessions count as
  // read; only activity after the baseline (or an explicit mark-unread, which
  // sets readAt = 0) surfaces the unread dot.
  const baseline = await loadUnreadBaseline()
  return all.map((s) => (s.readAt == null ? { ...s, readAt: baseline } : s))
}

export async function search(query: string, deep = true): Promise<
  { type: 'project' | 'session'; project: Project; session?: Session; snippet?: string }[]
> {
  const q = query.toLowerCase().trim()
  if (!q) return []

  const [projects, enabledStores] = await Promise.all([
    listProjects(),
    activeStores(),
  ])
  const hits: { type: 'project' | 'session'; project: Project; session?: Session; snippet?: string }[] = []

  // Match projects by name or path.
  for (const p of projects) {
    if (
      p.name.toLowerCase().includes(q) ||
      p.path.toLowerCase().includes(q)
    ) {
      hits.push({ type: 'project', project: p, snippet: p.path })
    }
  }

  // Match sessions by title/preview — only within projects that exist. Each
  // project can be scanned independently, so do the filesystem work in
  // parallel instead of making large workspaces wait on every prior folder.
  const sessionsByProjectPromise = Promise.all(
    projects.map(async (project) => ({
      project,
      sessions: await listSessions(project.path),
    })),
  )
  const sessionsByProject = await sessionsByProjectPromise
  for (const { project, sessions } of sessionsByProject) {
    for (const s of sessions) {
      const preview = s.preview ?? ''
      if (
        s.title.toLowerCase().includes(q) ||
        preview.toLowerCase().includes(q)
      ) {
        hits.push({
          type: 'session',
          project,
          session: s,
          snippet: preview || s.title,
        })
      }
    }
  }
  if (!deep) return hits.slice(0, 50)

  const searchableStores = (
    await Promise.all(
      enabledStores.map(async (store) =>
        store.searchSessions && (await store.isAvailable()) ? store : null,
      ),
    )
  ).filter((store): store is SessionStore => store !== null)
  const deepMatches = await Promise.all(
    projects.flatMap((project) =>
      searchableStores.map(async (store) => {
        try {
          return (await store.searchSessions!(project.path, q)).map((hit) => ({
            project,
            hit,
          }))
        } catch {
          return []
        }
      }),
    ),
  )
  const seen = new Set(
    hits
      .filter((hit) => hit.session)
      .map((hit) => `${hit.session!.provider}:${hit.session!.id}`),
  )
  for (const { project, hit } of deepMatches.flat()) {
    const key = `${hit.session.provider}:${hit.session.id}`
    if (seen.has(key)) continue
    seen.add(key)
    hits.push({
      type: 'session',
      project,
      session: hit.session,
      snippet: hit.snippet,
    })
  }
  return hits.slice(0, 50)
}
