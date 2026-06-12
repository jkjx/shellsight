import { describe, expect, it } from 'vitest'
import { nextNavIndex } from './sidebar-nav'

describe('nextNavIndex', () => {
  it('steps down/up from the clicked (cursor) row on the first arrow press', () => {
    // Cursor already seeded by a click at index 2 in a 5-row list.
    expect(nextNavIndex('ArrowDown', 2, 2, 5)).toBe(3)
    expect(nextNavIndex('ArrowUp', 2, 2, 5)).toBe(1)
  })

  it('clamps at the ends instead of wrapping', () => {
    expect(nextNavIndex('ArrowUp', 0, 0, 5)).toBe(0)
    expect(nextNavIndex('ArrowDown', 4, 4, 5)).toBe(4)
  })

  it('seeds onto the active row when no cursor is set yet', () => {
    // No click yet (cursorIndex < 0): first press lands on the open session.
    expect(nextNavIndex('ArrowDown', -1, 3, 5)).toBe(3)
    expect(nextNavIndex('ArrowUp', -1, 3, 5)).toBe(3)
  })

  it('seeds onto the first row when nothing is active either', () => {
    expect(nextNavIndex('ArrowDown', -1, -1, 5)).toBe(0)
  })

  it('returns -1 for an empty list', () => {
    expect(nextNavIndex('ArrowDown', -1, -1, 0)).toBe(-1)
  })
})
