import { describe, expect, it } from 'vitest'
import type { Session } from '@shared/types'
import { sessionStatusKind } from './session-status'

const baseSession: Session = {
  id: 's1',
  provider: 'codex',
  projectId: '/project',
  title: 'Session',
  createdAt: 100,
  updatedAt: 200,
  readAt: 100,
  archived: false,
}

describe('sessionStatusKind', () => {
  it('shows no dot for the active session even if it is unread or waiting', () => {
    expect(sessionStatusKind(baseSession, true, false, true)).toBe('time')
  })

  it('keeps explicit mark-unread visible on the active session', () => {
    expect(
      sessionStatusKind({ ...baseSession, readAt: 0 }, true, false, true),
    ).toBe('unread')
  })

  it('reserves blue unread status for inactive unread sessions', () => {
    expect(sessionStatusKind(baseSession, false, false, false)).toBe('unread')
  })

  it('prioritizes waiting over running for inactive sessions', () => {
    expect(sessionStatusKind(baseSession, false, true, true)).toBe('waiting')
  })
})
