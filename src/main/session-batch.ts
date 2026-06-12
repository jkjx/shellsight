import type { Provider, Session, SessionRefInput } from '../shared/types.js'
import { isSafeSessionId } from './ids.js'

/** How {@link resolveSessionBatch} reads projects and their sessions. Injected
 *  so the resolution logic stays pure and testable without disk I/O. */
export interface SessionBatchSource {
  listProjects(): Promise<ReadonlyArray<{ id: string; path: string }>>
  listSessions(projectPath: string): Promise<Session[]>
}

/**
 * Resolve a batch of session refs to their live {@link Session} records, reading
 * each referenced project's session list **exactly once**.
 *
 * This is the heart of the fast bulk archive/delete path: grouping by project
 * keeps the work at O(projects) disk scans instead of O(refs × projects), which
 * is what made bulk actions lag when every ref triggered its own all-projects
 * scan. Refs whose project or session can't be found are silently dropped, so
 * callers only ever act on sessions that genuinely exist.
 */
export async function resolveSessionBatch(
  refs: ReadonlyArray<SessionRefInput>,
  source: SessionBatchSource,
): Promise<Session[]> {
  const byProject = new Map<string, { provider: Provider; sessionId: string }[]>()
  for (const ref of refs) {
    if (!isSafeSessionId(ref.sessionId)) {
      throw new Error(`Invalid session id: ${ref.sessionId}`)
    }
    const group = byProject.get(ref.projectId) ?? []
    group.push({ provider: ref.provider, sessionId: ref.sessionId })
    byProject.set(ref.projectId, group)
  }

  const pathById = new Map(
    (await source.listProjects()).map((project) => [project.id, project.path]),
  )

  const resolved: Session[] = []
  for (const [projectId, group] of byProject) {
    const path = pathById.get(projectId)
    if (!path) continue
    const index = new Map(
      (await source.listSessions(path)).map((s) => [`${s.provider}:${s.id}`, s]),
    )
    for (const { provider, sessionId } of group) {
      const session = index.get(`${provider}:${sessionId}`)
      if (session) resolved.push(session)
    }
  }
  return resolved
}
