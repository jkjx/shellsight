import { describe, expect, it } from 'vitest'
import { rangeKeys } from './selection.js'

const keys = ['a', 'b', 'c', 'd', 'e']

describe('rangeKeys', () => {
  it('returns the inclusive span when target is below the anchor', () => {
    expect(rangeKeys(keys, 'b', 'd')).toEqual(['b', 'c', 'd'])
  })

  it('is order-independent (target above the anchor)', () => {
    expect(rangeKeys(keys, 'd', 'b')).toEqual(['b', 'c', 'd'])
  })

  it('returns a single key when anchor equals target', () => {
    expect(rangeKeys(keys, 'c', 'c')).toEqual(['c'])
  })

  it('spans the whole list from first to last', () => {
    expect(rangeKeys(keys, 'a', 'e')).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('returns empty when the anchor is missing', () => {
    expect(rangeKeys(keys, 'z', 'c')).toEqual([])
  })

  it('returns empty when the target is missing', () => {
    expect(rangeKeys(keys, 'c', 'z')).toEqual([])
  })

  it('returns empty for an empty list', () => {
    expect(rangeKeys([], 'a', 'b')).toEqual([])
  })
})
