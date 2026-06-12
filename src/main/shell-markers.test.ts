import { describe, expect, it } from 'vitest'
import { ShellMarkerParser } from './shell-markers.js'

const ESC = '\x1b'
const BEL = '\x07'
const cmd = (c: string) => `${ESC}]633;E;${c}${BEL}`
const exit = (n: number) => `${ESC}]633;D;${n}${BEL}`
const cwd = (p: string) => `${ESC}]7;file://host${p}${BEL}`

describe('ShellMarkerParser', () => {
  it('extracts a command marker amid normal output', () => {
    const p = new ShellMarkerParser()
    expect(p.push(`prompt$ ${cmd('npm run dev')}output`)).toEqual([
      { type: 'command', value: 'npm run dev' },
    ])
  })

  it('keeps semicolons in the command payload', () => {
    const p = new ShellMarkerParser()
    expect(p.push(cmd('git add . ; git commit'))).toEqual([
      { type: 'command', value: 'git add . ; git commit' },
    ])
  })

  it('parses exit and cwd markers', () => {
    const p = new ShellMarkerParser()
    expect(p.push(exit(0) + cwd('/Users/me/proj'))).toEqual([
      { type: 'exit', value: 0 },
      { type: 'cwd', value: '/Users/me/proj' },
    ])
  })

  it('reassembles a marker split across chunks', () => {
    const p = new ShellMarkerParser()
    const full = cmd('vim README.md')
    const mid = Math.floor(full.length / 2)
    expect(p.push(full.slice(0, mid))).toEqual([])
    expect(p.push(full.slice(mid))).toEqual([
      { type: 'command', value: 'vim README.md' },
    ])
  })

  it('ignores unrelated OSC sequences (e.g. window title)', () => {
    const p = new ShellMarkerParser()
    expect(p.push(`${ESC}]0;my title${BEL}${cmd('ls')}`)).toEqual([
      { type: 'command', value: 'ls' },
    ])
  })

  it('accepts the ST (ESC \\) terminator', () => {
    const p = new ShellMarkerParser()
    expect(p.push(`${ESC}]633;E;make build${ESC}\\`)).toEqual([
      { type: 'command', value: 'make build' },
    ])
  })

  it('does not grow its buffer without bound on a stray ESC', () => {
    const p = new ShellMarkerParser()
    // A long run with no terminator must not be retained wholesale.
    p.push(ESC + ']633;E;' + 'x'.repeat(20000))
    // A subsequent complete marker still parses.
    expect(p.push(cmd('done'))).toEqual([{ type: 'command', value: 'done' }])
  })
})
