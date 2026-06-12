import { describe, expect, it } from 'vitest'
import { buildScheduleEnv, computeRescheduleDelay } from './scheduler.js'

describe('computeRescheduleDelay', () => {
  const now = 1_700_000_000_000

  it('returns the full interval when the schedule has never run', () => {
    const delay = computeRescheduleDelay({ intervalMinutes: 60 }, now)
    expect(delay).toBe(60 * 60_000)
  })

  it('subtracts the elapsed time since the last run', () => {
    const delay = computeRescheduleDelay(
      { intervalMinutes: 60, lastRunAt: now - 20 * 60_000 },
      now,
    )
    expect(delay).toBe(40 * 60_000)
  })

  it('clamps to a 1s minimum when the interval has already passed', () => {
    const delay = computeRescheduleDelay(
      { intervalMinutes: 60, lastRunAt: now - 2 * 60 * 60_000 },
      now,
    )
    expect(delay).toBe(1000)
  })

  it('enforces a 1-minute interval floor', () => {
    // Even if a buggy interval slipped through (0 or negative), use 60_000.
    const delay = computeRescheduleDelay({ intervalMinutes: 0 }, now)
    expect(delay).toBe(60_000)
  })
})

describe('buildScheduleEnv', () => {
  it('always sets TERM=xterm-256color', () => {
    const out = buildScheduleEnv({})
    expect(out.TERM).toBe('xterm-256color')
  })

  it('strips CLI leak vars and node_modules/.bin from PATH', () => {
    const out = buildScheduleEnv({
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'x',
      AI_AGENT: 'codex',
      NO_COLOR: '1',
      USER: 'jane',
      PATH: '/usr/bin:/proj/node_modules/.bin',
    })
    expect(out.CLAUDECODE).toBeUndefined()
    expect(out.CLAUDE_CODE_SESSION_ID).toBeUndefined()
    expect(out.AI_AGENT).toBeUndefined()
    expect(out.NO_COLOR).toBeUndefined()
    expect(out.USER).toBe('jane')
    expect(out.PATH).toBe('/usr/bin')
  })
})
