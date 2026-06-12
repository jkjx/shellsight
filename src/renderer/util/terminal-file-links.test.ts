import { describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import { computeFileLinks } from './terminal-file-links'
import {
  TERMINAL_BARE_FILENAME_REGEX,
  TERMINAL_RELATIVE_PATH_REGEX,
} from './terminal-links'

// Build a minimal fake xterm Terminal whose buffer is `rows` worth of text.
// A row flagged `wrapped` is the soft-wrap continuation of the row above it
// (xterm sets isWrapped and emits no newline). Cols defaults to the widest row
// so a non-wrapped row isn't implicitly padded into the next.
function fakeTerm(rows: { text: string; wrapped?: boolean }[], cols?: number): Terminal {
  const width = cols ?? Math.max(...rows.map((r) => r.text.length))
  const lines = rows.map((row) => {
    const chars = [...row.text]
    return {
      isWrapped: !!row.wrapped,
      getCell: (x: number) => ({
        getWidth: () => 1,
        getChars: () => (x < chars.length ? chars[x] : ''),
      }),
    }
  })
  return {
    cols: width,
    rows: rows.length,
    buffer: { active: { getLine: (y: number) => lines[y] } },
  } as unknown as Terminal
}

describe('computeFileLinks', () => {
  it('links a relative path on a single line with the right range', () => {
    const activate = vi.fn()
    const term = fakeTerm([{ text: 'see docs/NOTES.md here' }])
    const links = computeFileLinks(term, 0, [
      { regex: TERMINAL_RELATIVE_PATH_REGEX, activate },
    ])
    expect(links).toHaveLength(1)
    expect(links[0].text).toBe('docs/NOTES.md')
    // 1-based, inclusive end. `docs/NOTES.md` starts at column 5.
    expect(links[0].range).toEqual({
      start: { x: 5, y: 1 },
      end: { x: 17, y: 1 },
    })
    links[0].activate({} as MouseEvent, links[0].text)
    expect(activate).toHaveBeenCalledWith('docs/NOTES.md')
  })

  it('links a relative path that soft-wraps across two rows', () => {
    const activate = vi.fn()
    // The path fills the first row exactly (no trailing space) and continues on
    // a wrapped row — the real layout that broke clicking before.
    const first = 'submission_pack/02A_ANNEX_II'
    const second = '_COMPLIANCE.csv'
    const term = fakeTerm(
      [{ text: first }, { text: second, wrapped: true }],
      first.length,
    )
    const links = computeFileLinks(term, 1, [
      { regex: TERMINAL_RELATIVE_PATH_REGEX, activate },
    ])
    expect(links).toHaveLength(1)
    expect(links[0].text).toBe(`${first}${second}`)
    // Starts at row 1 col 1, ends on row 2 at the last char of the suffix.
    expect(links[0].range.start).toEqual({ x: 1, y: 1 })
    expect(links[0].range.end).toEqual({ x: second.length, y: 2 })
  })

  it('links a bare filename', () => {
    const activate = vi.fn()
    const term = fakeTerm([{ text: 'open FINDINGS.md now' }])
    const links = computeFileLinks(term, 0, [
      { regex: TERMINAL_BARE_FILENAME_REGEX, activate },
    ])
    expect(links).toHaveLength(1)
    expect(links[0].text).toBe('FINDINGS.md')
  })

  it('does not double-link when matchers overlap', () => {
    const relative = vi.fn()
    const bare = vi.fn()
    const term = fakeTerm([{ text: 'edit docs/app.tsx today' }])
    const links = computeFileLinks(term, 0, [
      { regex: TERMINAL_RELATIVE_PATH_REGEX, activate: relative },
      { regex: TERMINAL_BARE_FILENAME_REGEX, activate: bare },
    ])
    // The bare regex won't match `app.tsx` (preceded by `/`), so only the
    // relative path links — and exactly once.
    expect(links).toHaveLength(1)
    expect(links[0].text).toBe('docs/app.tsx')
  })
})
