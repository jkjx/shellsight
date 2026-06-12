import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'

export const MIN_SIDEBAR_W = 200
export const MAX_SIDEBAR_W = 480
export const DEFAULT_SIDEBAR_W = 280

const clampWidth = (w: number) =>
  Math.max(MIN_SIDEBAR_W, Math.min(MAX_SIDEBAR_W, w))

const persistSettings = (settings: Parameters<typeof api.setSettings>[0]) => {
  void api
    .setSettings(settings)
    .catch((err) => console.error('[layout] save sidebar settings failed:', err))
}

/**
 * Sidebar collapse + width, including the drag-to-resize handler and width
 * persistence. `initialWidth` (from settings) is applied when it loads/changes.
 */
export function useSidebarLayout(initialWidth?: number, initialCollapsed?: boolean) {
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(
    initialCollapsed ?? false,
  )
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_W)
  const sidebarWidthRef = useRef(sidebarWidth)
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  sidebarWidthRef.current = sidebarWidth

  useEffect(() => {
    if (initialWidth) setSidebarWidth(clampWidth(initialWidth))
  }, [initialWidth])

  useEffect(() => {
    if (initialCollapsed != null) setSidebarCollapsedState(initialCollapsed)
  }, [initialCollapsed])

  useEffect(() => () => resizeCleanupRef.current?.(), [])

  const setSidebarCollapsed = useCallback(
    (next: boolean | ((collapsed: boolean) => boolean)) => {
      setSidebarCollapsedState((collapsed) => {
        const value = typeof next === 'function' ? next(collapsed) : next
        persistSettings({ sidebarCollapsed: value })
        return value
      })
    },
    [],
  )

  const onResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const start = { startX: e.clientX, startW: sidebarWidthRef.current }
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(clampWidth(start.startW + (ev.clientX - start.startX)))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      resizeCleanupRef.current = null
      persistSettings({ sidebarWidth: sidebarWidthRef.current })
    }
    resizeCleanupRef.current?.()
    resizeCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [])

  return { sidebarCollapsed, setSidebarCollapsed, sidebarWidth, onResizeStart }
}
