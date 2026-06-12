/**
 * Window zoom levels (1 = 100%), mirroring browser-style Ctrl/Cmd +/- zoom.
 *
 * Shared between the main process (the View-menu shortcuts and the IPC that
 * applies zoom to the BrowserWindow) and the renderer (the Appearance settings
 * dropdown) so the keyboard shortcuts, the menu, the dropdown, and the value
 * persisted to settings.json all snap to the same discrete steps.
 */
export const ZOOM_STEPS = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
] as const

export const ZOOM_MIN = ZOOM_STEPS[0]
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1]
export const DEFAULT_ZOOM = 1

/** Constrain an arbitrary factor to the supported range. */
export function clampZoom(factor: number): number {
  if (typeof factor !== 'number' || !Number.isFinite(factor)) return DEFAULT_ZOOM
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, factor))
}

/** Snap an arbitrary factor to the nearest discrete step. */
export function snapZoom(factor: number): number {
  const f = clampZoom(factor)
  let best: number = ZOOM_STEPS[0]
  for (const step of ZOOM_STEPS) {
    if (Math.abs(step - f) < Math.abs(best - f)) best = step
  }
  return best
}

/** The next step up (+1) or down (-1) for the keyboard/menu zoom shortcuts. */
export function stepZoom(current: number, direction: 1 | -1): number {
  const f = clampZoom(current)
  if (direction > 0) return ZOOM_STEPS.find((s) => s > f + 1e-9) ?? ZOOM_MAX
  return [...ZOOM_STEPS].reverse().find((s) => s < f - 1e-9) ?? ZOOM_MIN
}
