import { describe, expect, it } from 'vitest'
import { detectAwaitingInput } from './terminal-prompt'

describe('detectAwaitingInput', () => {
  it('detects the opencode permission prompt action bar', () => {
    const screen = [
      '⚠ Permission required',
      '  ← Access external directory /tmp',
      '',
      'Patterns',
      '  - /tmp/*',
      '',
      'Allow once   Allow always   Reject   ctrl+f fullscreen   ⇆ select   enter conf',
    ].join('\n')
    expect(detectAwaitingInput(screen)).toBe(true)
  })

  it('detects a Claude Code yes/no approval prompt', () => {
    const screen = [
      'Do you want to proceed?',
      '❯ 1. Yes',
      '  2. Yes, and don’t ask again',
      '  3. No, and tell Claude what to do differently',
    ].join('\n')
    expect(detectAwaitingInput(screen)).toBe(true)
  })

  it('is case-insensitive', () => {
    expect(detectAwaitingInput('ALLOW ONCE ... REJECT')).toBe(true)
  })

  it('does not fire on ordinary output that merely mentions a word', () => {
    expect(
      detectAwaitingInput(
        'The server will reject malformed requests with a 400 error.',
      ),
    ).toBe(false)
    expect(
      detectAwaitingInput('Updated permissions on the deploy key.'),
    ).toBe(false)
    expect(detectAwaitingInput('')).toBe(false)
  })
})
