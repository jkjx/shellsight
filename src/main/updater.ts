import { autoUpdater } from 'electron-updater'
import type { BrowserWindow } from 'electron'

/**
 * Minimal electron-updater wiring. Only runs in packaged builds — disabled
 * during `npm run dev`. Surfaces an "update available" event to the
 * renderer; the user decides when to install (no auto-restart).
 *
 * Requirements before this actually does anything:
 *   1. The app is packaged (not running from electron-vite dev)
 *   2. A signed release exists on https://github.com/jkjx/shellsight/releases
 *      (electron-updater verifies signature on macOS — see electron-builder.yml)
 *
 * Without those, this is a no-op and won't crash. Failures are logged but
 * not surfaced to the user — "update unavailable" is the normal startup state.
 */
export function initAutoUpdater(getWindow: () => BrowserWindow | null): () => void {
  if (!isProductionBuild()) return () => {}

  const send = (channel: string, payload: unknown) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    try {
      win.webContents.send(channel, payload)
    } catch {
      /* window closed while updater emitted */
    }
  }

  // electron-updater defaults to console logging full stacks for common early
  // release states such as a missing GitHub release feed. Keep startup quiet
  // and surface only the short message from our own error handler.
  autoUpdater.logger = null
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-available', (info) => {
    send('update:available', {
      version: info.version,
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    send('update:downloaded', {
      version: info.version,
    })
  })
  autoUpdater.on('error', (err) => {
    // Common in early days (no releases yet) — log, don't propagate.
    console.warn('[updater]', err.message)
  })

  // Check once shortly after launch, then every 4 hours.
  const check = () => {
    autoUpdater.checkForUpdates().catch(() => {
      /* swallow */
    })
  }
  const firstCheck = setTimeout(check, 30_000)
  const recurringCheck = setInterval(check, 4 * 60 * 60 * 1000)
  return () => {
    clearTimeout(firstCheck)
    clearInterval(recurringCheck)
    autoUpdater.removeAllListeners()
  }
}

/** electron-vite dev sets ELECTRON_RENDERER_URL; absence implies production. */
function isProductionBuild(): boolean {
  return !process.env.ELECTRON_RENDERER_URL
}
