import { describe, expect, it } from 'vitest'
import {
  classifyTerminalLink,
  findBareFilenames,
  findEllipsisPaths,
  findFilePaths,
  findRelativeFilePaths,
  stripEllipsisPrefix,
  stripLineColumnSuffix,
} from './terminal-links'

describe('findFilePaths', () => {
  it('matches absolute and home paths on a word boundary', () => {
    expect(findFilePaths('see /Users/me/file.txt for details')).toEqual([
      '/Users/me/file.txt',
    ])
    expect(findFilePaths('config at ~/.shellsight/projects.json')).toEqual([
      '~/.shellsight/projects.json',
    ])
  })

  it('matches a path at the very start of the text', () => {
    expect(findFilePaths('/etc/hosts is the file')).toEqual(['/etc/hosts'])
  })

  it('matches paths wrapped in parens or brackets', () => {
    expect(findFilePaths('open it (/var/log/system.log) now')).toEqual([
      '/var/log/system.log',
    ])
    expect(findFilePaths('[/tmp/out]')).toEqual(['/tmp/out'])
  })

  it('strips trailing sentence punctuation', () => {
    expect(findFilePaths('edit /etc/hosts.')).toEqual(['/etc/hosts'])
    expect(findFilePaths('files: /a/b, /c/d.')).toEqual(['/a/b', '/c/d'])
  })

  it('does not match the path inside a URL', () => {
    expect(
      findFilePaths('https://www.megaeth.com/blog-news/native-oracle here'),
    ).toEqual([])
  })

  it('does not match mid-word slashes', () => {
    expect(findFilePaths('use TCP/IP and/or UDP')).toEqual([])
  })

  it('keeps an editor-style line:col suffix in the raw match', () => {
    // The provider hands the raw match to classify, which strips it.
    expect(findFilePaths('at src refs /a/b.ts:12:3 here')).toEqual([
      '/a/b.ts:12:3',
    ])
  })

  it('finds paths across multiple lines', () => {
    expect(findFilePaths('first /a/one\nsecond /b/two')).toEqual([
      '/a/one',
      '/b/two',
    ])
  })
})

describe('findRelativeFilePaths', () => {
  it('matches project-relative paths with a file extension', () => {
    expect(findRelativeFilePaths('see docs/DEMO_CUE_CARD.md for cues')).toEqual([
      'docs/DEMO_CUE_CARD.md',
    ])
    expect(
      findRelativeFilePaths('plays demo-reel/apsn-demo-reel.webm on fail'),
    ).toEqual(['demo-reel/apsn-demo-reel.webm'])
  })

  it('keeps ./ and ../ prefixes and a line:col suffix', () => {
    expect(findRelativeFilePaths('run ./scripts/run.sh now')).toEqual([
      './scripts/run.sh',
    ])
    expect(findRelativeFilePaths('at src/main/ipc.ts:42:5 failed')).toEqual([
      'src/main/ipc.ts:42:5',
    ])
  })

  it('matches inside parens and strips trailing punctuation', () => {
    expect(findRelativeFilePaths('edit (src/App.tsx) please')).toEqual([
      'src/App.tsx',
    ])
    expect(findRelativeFilePaths('open docs/NOTES.md.')).toEqual([
      'docs/NOTES.md',
    ])
  })

  it('ignores prose slashes and extensionless tokens', () => {
    expect(findRelativeFilePaths('use and/or, AI / server, TCP/IP')).toEqual([])
    expect(findRelativeFilePaths('the src/main directory')).toEqual([])
    expect(findRelativeFilePaths('run pnpm demo:check today')).toEqual([])
  })

  it('matches a directory with a trailing slash but not extensionless slashes', () => {
    expect(
      findRelativeFilePaths('in ariba_deep_dives/2026-06-04/1110_NUH/ now'),
    ).toEqual(['ariba_deep_dives/2026-06-04/1110_NUH/'])
    // No extension and no trailing slash -> prose, not a path.
    expect(findRelativeFilePaths('use and/or, TCP/IP today')).toEqual([])
  })

  it('does not match absolute paths or URLs', () => {
    expect(findRelativeFilePaths('/Users/me/foo.md is absolute')).toEqual([])
    expect(
      findRelativeFilePaths('https://example.com/path/to/page.html here'),
    ).toEqual([])
  })
})

describe('findBareFilenames', () => {
  it('matches a bare filename with a known extension', () => {
    expect(findBareFilenames('open FINDINGS.md now')).toEqual(['FINDINGS.md'])
    expect(
      findBareFilenames('the 00_SUBMISSION_CHECKLIST.md file'),
    ).toEqual(['00_SUBMISSION_CHECKLIST.md'])
  })

  it('keeps a line:col suffix and matches inside parens', () => {
    expect(findBareFilenames('at index.ts:5:2 failed')).toEqual(['index.ts:5:2'])
    expect(findBareFilenames('see (config.json) here')).toEqual(['config.json'])
  })

  it('does not match a filename that is part of a longer path', () => {
    // The look-behind excludes a token preceded by `/`; the relative-path
    // regex owns `docs/FINDINGS.md`.
    expect(findBareFilenames('see docs/FINDINGS.md here')).toEqual([])
  })

  it('ignores version numbers and unknown extensions', () => {
    expect(findBareFilenames('version 2.0 of the 3.14 release')).toEqual([])
    expect(findBareFilenames('the value is x.y and a.bcdefg token')).toEqual([])
  })
})

describe('findEllipsisPaths', () => {
  it('matches paths abbreviated with a leading ellipsis', () => {
    expect(
      findEllipsisPaths('1. …/SUBMISSION/AttendanceApp_PartC_Compliance.pdf — x'),
    ).toEqual(['…/SUBMISSION/AttendanceApp_PartC_Compliance.pdf'])
    expect(findEllipsisPaths('see .../foo/bar.pdf here')).toEqual([
      '.../foo/bar.pdf',
    ])
    expect(findEllipsisPaths('…/just_a_file.md')).toEqual(['…/just_a_file.md'])
  })

  it('does not match a trailing ellipsis in prose', () => {
    expect(findEllipsisPaths('I thought about it… nothing here')).toEqual([])
  })
})

describe('stripEllipsisPrefix', () => {
  it('removes a leading …/ or .../ marker only', () => {
    expect(stripEllipsisPrefix('…/SUBMISSION/x.pdf')).toBe('SUBMISSION/x.pdf')
    expect(stripEllipsisPrefix('.../a/b.md')).toBe('a/b.md')
    expect(stripEllipsisPrefix('docs/x.md')).toBe('docs/x.md')
  })
})

describe('stripLineColumnSuffix', () => {
  it('removes :line and :line:col suffixes', () => {
    expect(stripLineColumnSuffix('/a/b.ts:12:3')).toBe('/a/b.ts')
    expect(stripLineColumnSuffix('/a/b.ts:12')).toBe('/a/b.ts')
  })

  it('leaves a bare path or a non-numeric colon untouched', () => {
    expect(stripLineColumnSuffix('/a/b.ts')).toBe('/a/b.ts')
    expect(stripLineColumnSuffix('/a/b:c')).toBe('/a/b:c')
  })
})

describe('classifyTerminalLink', () => {
  it('routes web and mailto URLs to the browser', () => {
    expect(classifyTerminalLink('https://example.com/x')).toEqual({
      kind: 'external',
      value: 'https://example.com/x',
    })
    expect(classifyTerminalLink('mailto:a@b.com')).toEqual({
      kind: 'external',
      value: 'mailto:a@b.com',
    })
  })

  it('routes file:// URLs and bare paths to Finder', () => {
    expect(classifyTerminalLink('file:///a/b')).toEqual({
      kind: 'file',
      value: 'file:///a/b',
    })
    expect(classifyTerminalLink('~/Documents/foo.md')).toEqual({
      kind: 'file',
      value: '~/Documents/foo.md',
    })
  })

  it('strips a line:col suffix from a bare path', () => {
    expect(classifyTerminalLink('/a/b.ts:12:3')).toEqual({
      kind: 'file',
      value: '/a/b.ts',
    })
  })
})
