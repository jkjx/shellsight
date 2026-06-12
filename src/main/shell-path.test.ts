import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  buildShellPathProbeCommand,
  mergePaths,
  parseShellPathOutput,
} from './shell-path.js'

const DELIM = '__SHELLSIGHT_PATH_START__'
const END = '__SHELLSIGHT_PATH_END__'

describe('parseShellPathOutput', () => {
  it('extracts the PATH between the delimiters', () => {
    const out = `${DELIM}/opt/homebrew/bin:/usr/bin${END}\n`
    expect(parseShellPathOutput(out)).toBe('/opt/homebrew/bin:/usr/bin')
  })

  it('ignores rc-file noise printed around the markers', () => {
    const out = `Welcome to zsh!\nnvm loaded\n${DELIM}/usr/bin:/bin${END}\nbye\n`
    expect(parseShellPathOutput(out)).toBe('/usr/bin:/bin')
  })

  it('returns null when markers are missing', () => {
    expect(parseShellPathOutput('no markers here')).toBeNull()
  })

  it('returns null when the value is empty', () => {
    expect(parseShellPathOutput(`${DELIM}${END}`)).toBeNull()
  })

  it('returns null when markers are out of order', () => {
    expect(parseShellPathOutput(`${END}/usr/bin${DELIM}`)).toBeNull()
  })
})

describe('mergePaths', () => {
  it('puts resolved entries first, then unique current entries', () => {
    expect(mergePaths('/opt/homebrew/bin:/usr/bin', '/usr/bin:/sbin')).toBe(
      '/opt/homebrew/bin:/usr/bin:/sbin',
    )
  })

  it('de-duplicates while preserving first-seen order', () => {
    expect(mergePaths('/a:/b:/a', '/b:/c')).toBe('/a:/b:/c')
  })

  it('handles an undefined current PATH', () => {
    expect(mergePaths('/opt/homebrew/bin', undefined)).toBe('/opt/homebrew/bin')
  })

  it('drops empty segments', () => {
    expect(mergePaths('/a::/b', ':/c:')).toBe('/a:/b:/c')
  })
})

describe('buildShellPathProbeCommand', () => {
  it('keeps the end marker separate from the PATH variable name', () => {
    const stdout = execFileSync('/bin/sh', ['-c', buildShellPathProbeCommand()], {
      encoding: 'utf8',
      env: { PATH: '/tmp/shellsight-bin:/usr/bin' },
    })

    expect(parseShellPathOutput(stdout)).toBe('/tmp/shellsight-bin:/usr/bin')
  })
})
