import { describe, expect, it } from 'vitest'
import {
  formatDroppedPaths,
  parseExplorerDragPaths,
  quoteDroppedPath,
  resolveProjectPath,
} from './dropped-paths'

describe('dropped path formatting', () => {
  it('keeps simple paths readable', () => {
    expect(quoteDroppedPath('/tmp/report.md')).toBe('/tmp/report.md')
  })

  it('quotes whitespace and embedded apostrophes for terminal input', () => {
    expect(quoteDroppedPath("/tmp/June's report.md")).toBe(
      "'/tmp/June'\\''s report.md'",
    )
  })

  it('formats multiple dropped items without submitting the prompt', () => {
    expect(formatDroppedPaths(['/tmp/a.md', '/tmp/two words.md'])).toBe(
      "/tmp/a.md '/tmp/two words.md'",
    )
  })
})

describe('explorer drag payloads', () => {
  it('parses the JSON array of relative paths', () => {
    expect(parseExplorerDragPaths('["src/a.ts","docs/b.md"]')).toEqual([
      'src/a.ts',
      'docs/b.md',
    ])
  })

  it('returns [] for non-JSON or wrong-shaped payloads', () => {
    expect(parseExplorerDragPaths('src/a.ts')).toEqual([])
    expect(parseExplorerDragPaths('[1,2,3]')).toEqual([])
    expect(parseExplorerDragPaths('')).toEqual([])
  })

  it('resolves relative paths against the project root', () => {
    expect(resolveProjectPath('/work/proj', 'src/a.ts')).toBe('/work/proj/src/a.ts')
  })

  it('normalizes redundant separators', () => {
    expect(resolveProjectPath('/work/proj/', '/src/a.ts')).toBe('/work/proj/src/a.ts')
    expect(resolveProjectPath('/work/proj', '')).toBe('/work/proj')
  })
})
