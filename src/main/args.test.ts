import { describe, expect, it } from 'vitest'
import { tokenizeArgs } from './args.js'

describe('tokenizeArgs', () => {
  it('returns [] for empty / nullish input', () => {
    expect(tokenizeArgs('')).toEqual([])
    expect(tokenizeArgs(undefined)).toEqual([])
    expect(tokenizeArgs(null)).toEqual([])
    expect(tokenizeArgs('   ')).toEqual([])
  })

  it('splits on whitespace', () => {
    expect(tokenizeArgs('--dangerously-skip-permissions')).toEqual([
      '--dangerously-skip-permissions',
    ])
    expect(tokenizeArgs('--model opus --verbose')).toEqual([
      '--model',
      'opus',
      '--verbose',
    ])
  })

  it('collapses runs of whitespace (spaces, tabs)', () => {
    expect(tokenizeArgs('  --a    --b\t--c ')).toEqual(['--a', '--b', '--c'])
  })

  it('keeps double-quoted values with spaces as one token', () => {
    expect(tokenizeArgs('--system-prompt "be terse and kind"')).toEqual([
      '--system-prompt',
      'be terse and kind',
    ])
  })

  it('keeps single-quoted values as one token', () => {
    expect(tokenizeArgs("--msg 'hello world'")).toEqual(['--msg', 'hello world'])
  })

  it('preserves an explicitly empty quoted token', () => {
    expect(tokenizeArgs('--name ""')).toEqual(['--name', ''])
  })

  it('handles quotes adjacent to text', () => {
    expect(tokenizeArgs('--flag="a b"')).toEqual(['--flag=a b'])
  })
})
