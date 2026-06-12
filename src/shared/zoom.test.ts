import { describe, expect, it } from 'vitest'
import { clampZoom, snapZoom, stepZoom, ZOOM_MAX, ZOOM_MIN } from './zoom'

describe('clampZoom', () => {
  it('constrains to the supported range', () => {
    expect(clampZoom(10)).toBe(ZOOM_MAX)
    expect(clampZoom(0.1)).toBe(ZOOM_MIN)
    expect(clampZoom(1.25)).toBe(1.25)
  })

  it('falls back to 100% for non-finite input', () => {
    expect(clampZoom(NaN)).toBe(1)
    expect(clampZoom(Infinity)).toBe(1)
    expect(clampZoom(undefined as unknown as number)).toBe(1)
  })
})

describe('snapZoom', () => {
  it('snaps an arbitrary factor to the nearest step', () => {
    expect(snapZoom(1.02)).toBe(1)
    expect(snapZoom(1.2)).toBe(1.25)
    expect(snapZoom(0.7)).toBe(0.67)
  })
})

describe('stepZoom', () => {
  it('moves to the adjacent step', () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
  })

  it('clamps at the ends', () => {
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX)
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN)
  })

  it('steps relative to a clamped, possibly off-grid value', () => {
    expect(stepZoom(1.2, 1)).toBe(1.25)
    expect(stepZoom(1.2, -1)).toBe(1.1)
  })
})
