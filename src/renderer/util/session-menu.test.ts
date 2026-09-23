import { describe, expect, it, vi } from 'vitest'
import type { Session } from '@shared/types'
import { sessionMenuItems, type SessionMenuActions } from './session-menu'

function session(overrides: Partial<Session>): Session {
  return {
    id: 's1',
    provider: 'claude',
    projectId: '/p',
    title: 'Title',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    readAt: 3,
    ...overrides,
  }
}

function actions(overrides: Partial<SessionMenuActions> = {}): SessionMenuActions {
  return {
    canDelete: true,
    isBackground: false,
    toggleRead: vi.fn(),
    togglePinned: vi.fn(),
    toggleArchived: vi.fn(),
    rename: vi.fn(),
    revealInFinder: vi.fn(),
    fork: vi.fn(),
    stopBackground: vi.fn(),
    moveToJunk: vi.fn(),
    ...overrides,
  }
}

const labels = (s: Session, a: SessionMenuActions) =>
  sessionMenuItems(s, a).map((i) => i.label)

describe('sessionMenuItems', () => {
  it('offers fork for Claude sessions', () => {
    expect(labels(session({}), actions())).toEqual([
      'Mark as unread',
      'Pin session',
      'Archive session',
      'Rename session',
      'Fork session',
      'Move to Junk',
    ])
  })

  it('offers stop only for background Claude sessions', () => {
    expect(labels(session({}), actions({ isBackground: true }))).toContain(
      'Stop background session',
    )
  })

  it('shell sessions get Reveal in Finder and no fork', () => {
    const l = labels(session({ provider: 'shell' }), actions())
    expect(l).toContain('Reveal in Finder')
    expect(l).not.toContain('Fork session')
  })

  it('disables Junk when the provider cannot delete', () => {
    const junk = sessionMenuItems(
      session({ provider: 'opencode' }),
      actions({ canDelete: false }),
    ).at(-1)
    expect(junk).toMatchObject({ label: 'Move to Junk', disabled: true })
  })

  it('passes the unread state to toggleRead', () => {
    const a = actions()
    const read = sessionMenuItems(session({ readAt: 0 }), a)[0]
    expect(read.label).toBe('Mark as read')
    read.onSelect?.()
    expect(a.toggleRead).toHaveBeenCalledWith(true)
  })
})
