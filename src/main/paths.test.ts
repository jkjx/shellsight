import { describe, expect, it, vi } from 'vitest'
import { encodeClaudePath } from './paths.js'

describe('encodeClaudePath', () => {
  it('replaces forward slashes with dashes', () => {
    expect(encodeClaudePath('/Users/jane/Documents/GitHub/shellsight')).toBe(
      '-Users-jane-Documents-GitHub-shellsight',
    )
  })

  it('handles a bare root path', () => {
    expect(encodeClaudePath('/')).toBe('-')
  })

  it('handles a relative-looking path', () => {
    expect(encodeClaudePath('foo/bar/baz')).toBe('foo-bar-baz')
  })

  it('leaves a path with no slashes untouched', () => {
    expect(encodeClaudePath('shellsight')).toBe('shellsight')
  })

  it('honors KILO_DB when resolving the Kilo database path', async () => {
    const previous = process.env['KILO_DB']
    process.env['KILO_DB'] = '/tmp/custom-kilo.db'
    vi.resetModules()
    try {
      const paths = await import('./paths.js')
      expect(paths.KILO_DB).toBe('/tmp/custom-kilo.db')
    } finally {
      if (previous == null) delete process.env['KILO_DB']
      else process.env['KILO_DB'] = previous
      vi.resetModules()
    }
  })
})
