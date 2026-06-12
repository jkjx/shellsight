import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'

const MIN_EXPLORER_W = 220
const MAX_EXPLORER_W = 520
const DEFAULT_EXPLORER_W = 300

const clampWidth = (width: number) =>
  Math.max(MIN_EXPLORER_W, Math.min(MAX_EXPLORER_W, width))

const persistSettings = (settings: Parameters<typeof api.setSettings>[0]) => {
  void api
    .setSettings(settings)
    .catch((err) => console.error('[layout] save explorer settings failed:', err))
}

export function useExplorerLayout(initialVisible?: boolean, initialWidth?: number) {
  const [explorerVisible, setExplorerVisible] = useState(initialVisible ?? false)
  const [explorerWidth, setExplorerWidth] = useState(DEFAULT_EXPLORER_W)
  const explorerWidthRef = useRef(explorerWidth)
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  explorerWidthRef.current = explorerWidth

  useEffect(() => {
    if (initialVisible != null) setExplorerVisible(initialVisible)
  }, [initialVisible])

  useEffect(() => {
    if (initialWidth) setExplorerWidth(clampWidth(initialWidth))
  }, [initialWidth])

  useEffect(() => () => resizeCleanupRef.current?.(), [])

  const toggleExplorer = useCallback(() => {
    setExplorerVisible((visible) => {
      persistSettings({ explorerVisible: !visible })
      return !visible
    })
  }, [])

  // Force the panel open (e.g. when the user clicks a project folder). No-op if
  // it's already visible, so we don't re-persist on every click.
  const showExplorer = useCallback(() => {
    setExplorerVisible((visible) => {
      if (!visible) persistSettings({ explorerVisible: true })
      return true
    })
  }, [])

  const onResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const start = { startX: e.clientX, startW: explorerWidthRef.current }
    const onMove = (ev: MouseEvent) => {
      setExplorerWidth(clampWidth(start.startW - (ev.clientX - start.startX)))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      resizeCleanupRef.current = null
      persistSettings({ explorerWidth: explorerWidthRef.current })
    }
    resizeCleanupRef.current?.()
    resizeCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [])

  return {
    explorerVisible,
    explorerWidth,
    toggleExplorer,
    showExplorer,
    onExplorerResizeStart: onResizeStart,
  }
}
