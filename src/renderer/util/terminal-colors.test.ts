import { describe, expect, it } from 'vitest'
import { terminalColorQueryResponse } from './terminal-colors.js'

describe('terminalColorQueryResponse', () => {
  it('answers foreground and background OSC queries', () => {
    expect(terminalColorQueryResponse(10, '?')).toBe(
      '\x1b]10;rgb:d4d4/d4d4/d4d4\x1b\\',
    )
    expect(terminalColorQueryResponse(11, '?')).toBe(
      '\x1b]11;rgb:1717/1717/1717\x1b\\',
    )
  })

  it('ignores OSC values that are not supported queries', () => {
    expect(terminalColorQueryResponse(10, '#ffffff')).toBeNull()
    expect(terminalColorQueryResponse(12, '?')).toBeNull()
  })
})
