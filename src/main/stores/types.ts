import type { Provider, Session } from '../../shared/types.js'

export interface ProviderProjectInfo {
  /** Absolute cwd. */
  path: string
  sessionCount: number
  /** Most-recent updatedAt across this provider's sessions in this project. */
  lastActivity: number
}

export interface SessionStore {
  provider: Provider
  isAvailable(): Promise<boolean>
  listProjectInfos(): Promise<ProviderProjectInfo[]>
  listSessions(projectPath: string): Promise<Session[]>
  searchSessions?(
    projectPath: string,
    query: string,
  ): Promise<{ session: Session; snippet: string }[]>
  /** Optional — delete underlying session data. */
  deleteSession?(sessionId: string): Promise<void>
}
