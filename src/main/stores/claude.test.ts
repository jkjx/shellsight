import { describe, expect, it } from 'vitest'
import { extractText, isMetaMessage, truncateTitle } from './claude.js'

describe('extractText', () => {
  it('returns a plain string as-is', () => {
    expect(extractText('hello world')).toBe('hello world')
  })

  it('pulls the first text block out of a content array', () => {
    expect(
      extractText([
        { type: 'text', text: 'first' },
        { type: 'text', text: 'second' },
      ]),
    ).toBe('first')
  })

  it('skips array entries with no text field', () => {
    expect(
      extractText([
        { type: 'image' },
        { type: 'text', text: 'finally' },
      ]),
    ).toBe('finally')
  })

  it('returns null for missing or unknown shapes', () => {
    expect(extractText(undefined)).toBeNull()
    expect(extractText(null)).toBeNull()
    expect(extractText(42)).toBeNull()
    expect(extractText({ text: 'top-level not array' })).toBeNull()
  })
})

describe('isMetaMessage', () => {
  it('flags Claude meta blocks that should not bump activity', () => {
    expect(isMetaMessage('<local-command-stdout>foo</local-command-stdout>')).toBe(
      true,
    )
    expect(isMetaMessage('<command-name>run</command-name>')).toBe(true)
    expect(isMetaMessage('<command-message>doing</command-message>')).toBe(true)
    expect(isMetaMessage('Caveat: tools may be limited')).toBe(true)
    expect(isMetaMessage('<system-reminder>hello</system-reminder>')).toBe(true)
  })

  it('tolerates leading whitespace', () => {
    expect(isMetaMessage('   <system-reminder>x</system-reminder>')).toBe(true)
  })

  it('does not flag real user prompts', () => {
    expect(isMetaMessage('please help me debug this')).toBe(false)
    expect(isMetaMessage('<thinking>this is a tag not a meta block</thinking>')).toBe(
      false,
    )
  })
})

describe('truncateTitle', () => {
  it('collapses whitespace + trims', () => {
    expect(truncateTitle('  hello\n\nworld  ')).toBe('hello world')
  })

  it('passes short strings through unchanged', () => {
    expect(truncateTitle('short title')).toBe('short title')
  })

  it('truncates strings longer than 80 chars with an ellipsis', () => {
    const long = 'x'.repeat(120)
    const out = truncateTitle(long)
    // 77 source chars + ellipsis = 78 chars
    expect(out.length).toBe(78)
    expect(out.endsWith('…')).toBe(true)
  })

  it('handles exactly-80-char strings without truncation', () => {
    const eighty = 'x'.repeat(80)
    expect(truncateTitle(eighty)).toBe(eighty)
  })
})
