import { describe, expect, it } from 'vitest'
import { didSessionOrderChange } from './session-animation'

describe('didSessionOrderChange', () => {
  it('does not animate unchanged visible session order', () => {
    expect(
      didSessionOrderChange(
        ['claude:a', 'codex:b', 'shell:c'],
        ['claude:a', 'codex:b', 'shell:c'],
      ),
    ).toBe(false)
  })

  it('animates reordered sessions', () => {
    expect(
      didSessionOrderChange(
        ['claude:a', 'codex:b', 'shell:c'],
        ['codex:b', 'claude:a', 'shell:c'],
      ),
    ).toBe(true)
  })

  it('animates inserted or removed sessions', () => {
    expect(didSessionOrderChange(['claude:a'], ['claude:a', 'codex:b'])).toBe(
      true,
    )
    expect(didSessionOrderChange(['claude:a', 'codex:b'], ['claude:a'])).toBe(
      true,
    )
  })
})
