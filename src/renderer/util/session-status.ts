import type { Session } from '@shared/types'

export type SessionStatusKind = 'time' | 'waiting' | 'running' | 'unread'

/** Sidebar status precedence for a persisted session row. */
export function sessionStatusKind(
  session: Session,
  isActive: boolean,
  isRunning: boolean,
  isWaiting: boolean,
): SessionStatusKind {
  const isUnread = session.updatedAt > (session.readAt ?? 0)
  if (isActive) return session.readAt === 0 && isUnread ? 'unread' : 'time'
  if (isWaiting) return 'waiting'
  if (isRunning) return 'running'
  if (isUnread) return 'unread'
  return 'time'
}
