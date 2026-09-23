import { describe, expect, it } from 'vitest'
import {
  findBackgroundHandle,
  parseBackgroundSessions,
} from './claude-background.js'

const agents = JSON.stringify([
  {
    id: '002c137f',
    kind: 'background',
    sessionId: '002c137f-f58b-4c2a-bd49-c498d78b93f8',
  },
  { kind: 'interactive', sessionId: '439f78e9-945f-4f1a-ba45-b3ec3040b954' },
])

describe('findBackgroundHandle', () => {
  it('returns the attach handle for a background session', () => {
    expect(
      findBackgroundHandle(agents, '002c137f-f58b-4c2a-bd49-c498d78b93f8'),
    ).toBe('002c137f')
  })

  it('ignores interactive sessions', () => {
    expect(
      findBackgroundHandle(agents, '439f78e9-945f-4f1a-ba45-b3ec3040b954'),
    ).toBeNull()
  })

  it('returns null for unknown sessions and bad output', () => {
    expect(findBackgroundHandle(agents, 'nope')).toBeNull()
    expect(findBackgroundHandle('not json', 'nope')).toBeNull()
    expect(findBackgroundHandle('{}', 'nope')).toBeNull()
  })
})

describe('parseBackgroundSessions', () => {
  it('keeps handle and status of background sessions only', () => {
    const json = JSON.stringify([
      { id: 'abc', kind: 'background', sessionId: 's1', status: 'busy' },
      { id: 'def', kind: 'background', sessionId: 's2' },
      { kind: 'interactive', sessionId: 's3', status: 'idle' },
      { kind: 'background', sessionId: 's4' },
    ])
    expect(parseBackgroundSessions(json)).toEqual([
      { sessionId: 's1', handle: 'abc', status: 'busy' },
      { sessionId: 's2', handle: 'def', status: undefined },
    ])
  })
})
