import { describe, expect, it } from 'vitest'
import { cleanEnv } from './env.js'

describe('cleanEnv', () => {
  it('strips CLAUDECODE and CLAUDE_CODE_* env vars', () => {
    const out = cleanEnv({
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'abc',
      CLAUDE_CODE_ENTRY: 'cli',
      CLAUDE_OTHER: 'keep',
      HOME: '/home/user',
    })
    expect(out.CLAUDECODE).toBeUndefined()
    expect(out.CLAUDE_CODE_SESSION_ID).toBeUndefined()
    expect(out.CLAUDE_CODE_ENTRY).toBeUndefined()
    expect(out.CLAUDE_OTHER).toBe('keep')
    expect(out.HOME).toBe('/home/user')
  })

  it('strips CODEX_*, OPENCODE_*, and AI_AGENT', () => {
    const out = cleanEnv({
      CODEX_SESSION: 'xyz',
      OPENCODE_TOKEN: 'tok',
      AI_AGENT: 'codex',
      USER: 'jane',
    })
    expect(out.CODEX_SESSION).toBeUndefined()
    expect(out.OPENCODE_TOKEN).toBeUndefined()
    expect(out.AI_AGENT).toBeUndefined()
    expect(out.USER).toBe('jane')
  })

  it('strips an inherited NO_COLOR override', () => {
    const out = cleanEnv({ NO_COLOR: '1', USER: 'jane' })
    expect(out.NO_COLOR).toBeUndefined()
    expect(out.USER).toBe('jane')
  })

  it('filters node_modules/.bin entries from PATH', () => {
    const out = cleanEnv({
      PATH: '/usr/local/bin:/Users/me/proj/node_modules/.bin:/Users/me/node_modules/.bin:/usr/bin',
    })
    const parts = (out.PATH ?? '').split(':')
    expect(parts).toContain('/usr/local/bin')
    expect(parts).toContain('/usr/bin')
    expect(parts.some((p) => p.endsWith('node_modules/.bin'))).toBe(false)
  })

  it('handles a trailing-slash node_modules/.bin entry', () => {
    const out = cleanEnv({ PATH: '/usr/bin:/proj/node_modules/.bin/' })
    expect((out.PATH ?? '').split(':')).not.toContain('/proj/node_modules/.bin/')
  })

  it('keeps PATH entries that merely contain node_modules elsewhere', () => {
    const out = cleanEnv({
      PATH: '/Users/me/node_modules_keep/bin:/usr/bin',
    })
    expect((out.PATH ?? '').split(':')).toContain(
      '/Users/me/node_modules_keep/bin',
    )
  })

  it('does not blow up when PATH is unset', () => {
    const out = cleanEnv({ FOO: 'bar' })
    expect(out.FOO).toBe('bar')
    expect(out.PATH).toBeUndefined()
  })
})
