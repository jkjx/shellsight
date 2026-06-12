import { describe, expect, it } from 'vitest'
import type { LivePane } from '@shared/types'
import { livePaneMatchesSession, sessionKeyFor } from './paneKeys'

describe('pane/session identity keys', () => {
  it('keeps sessions with the same provider id distinct across projects', () => {
    expect(sessionKeyFor('codex', '/repo/inoetic', 'same-id')).not.toBe(
      sessionKeyFor('codex', '/repo/apsn', 'same-id'),
    )
  })

  it('matches live panes by provider, project, and session id', () => {
    const pane: LivePane = {
      openPaneKey: 'codex:/repo/inoetic:new:1',
      paneId: 'pane-1',
      provider: 'codex',
      projectPath: '/repo/inoetic',
      resolvedSessionId: 'same-id',
      startedAt: 1,
      activity: 'idle',
    }

    expect(
      livePaneMatchesSession(pane, 'codex', '/repo/inoetic', 'same-id'),
    ).toBe(true)
    expect(livePaneMatchesSession(pane, 'codex', '/repo/apsn', 'same-id')).toBe(
      false,
    )
  })
})
