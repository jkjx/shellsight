import type { LivePane, Provider } from '@shared/types'

/** An open terminal pane (one per visible session/new-session). */
export interface OpenPane {
  key: string
  provider: Provider
  projectPath: string
  resumeSessionId?: string
  /** Branch a copy of resumeSessionId instead of continuing it. The pane then
   *  behaves like a new session until its forked id is reconciled. */
  forkSession?: boolean
}

/** A sidebar multi-select reference to a session. */
export interface SessionRef {
  provider: Provider
  projectId: string
  sessionId: string
  archived: boolean
}

/** Stable identifier for an open pane. */
export function paneKeyFor(
  provider: Provider,
  projectPath: string,
  sessionId?: string,
  uniqueSuffix?: string,
): string {
  if (sessionId) return `${provider}:${projectPath}:${sessionId}`
  return `${provider}:${projectPath}:new:${uniqueSuffix ?? 'default'}`
}

/** Stable key for a session in UI maps. Session ids are provider-native, so
 *  include the project path to avoid aliasing rows from different folders. */
export function sessionKeyFor(
  provider: Provider,
  projectPath: string,
  sessionId: string,
): string {
  return `${provider}:${projectPath}:${sessionId}`
}

export function livePaneMatchesSession(
  pane: Pick<
    LivePane,
    'provider' | 'projectPath' | 'sessionId' | 'resolvedSessionId'
  >,
  provider: Provider,
  projectPath: string,
  sessionId: string,
): boolean {
  return (
    pane.provider === provider &&
    pane.projectPath === projectPath &&
    (pane.sessionId === sessionId || pane.resolvedSessionId === sessionId)
  )
}
