import { describe, expect, it } from 'vitest'
import type { Settings } from '../shared/types.js'
import { scheduleSpawnSpec, scheduleSupportsSession } from './providers.js'

const settings = {} as Settings

describe('scheduleSupportsSession', () => {
  it('is true only for claude', () => {
    expect(scheduleSupportsSession('claude')).toBe(true)
    expect(scheduleSupportsSession('codex')).toBe(false)
    expect(scheduleSupportsSession('shell')).toBe(false)
  })
})

describe('scheduleSpawnSpec session continuity', () => {
  it('runs a bare prompt when no session is requested', async () => {
    const spec = await scheduleSpawnSpec('claude', 'hi', settings)
    expect(spec.cmd).toBe('claude')
    expect(spec.args).toEqual(['-p', 'hi'])
  })

  it('pins a new session with --session-id on first run', async () => {
    const spec = await scheduleSpawnSpec('claude', 'hi', settings, {
      id: 'abc-123',
      isNew: true,
    })
    expect(spec.args).toEqual(['--session-id', 'abc-123', '-p', 'hi'])
  })

  it('resumes the same session on subsequent runs', async () => {
    const spec = await scheduleSpawnSpec('claude', 'hi', settings, {
      id: 'abc-123',
      isNew: false,
    })
    expect(spec.args).toEqual(['--resume', 'abc-123', '-p', 'hi'])
  })
})
