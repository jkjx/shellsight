import { app, BrowserWindow, nativeTheme, session, shell } from 'electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerIpc } from './ipc.js'
import { installAppMenu } from './menu.js'
import { PtyManager } from './pty.js'
import { SchedulerManager } from './scheduler.js'
import { applyLoginShellPath } from './shell-path.js'
import { loadSettings, saveSettings } from './store.js'
import { listProjects } from './stores/index.js'
import { initAutoUpdater } from './updater.js'
import { Watcher } from './watcher.js'
import type { ChangeEvent } from '../shared/types.js'
import { clampZoom, DEFAULT_ZOOM, stepZoom } from '../shared/zoom.js'

let mainWindow: BrowserWindow | null = null
let disposeAutoUpdater = () => {}
const isSmokeTest = process.env['SHELLSIGHT_SMOKE_TEST'] === '1'

// In dev (`npm run dev`) run as a fully separate app so a locally-installed
// ShellSight keeps running untouched: a distinct userData gives the dev build its
// own single-instance lock + Electron state, and the dev script points
// SHELLSIGHT_DATA_DIR at its own ~/.shellsight-dir. Without this both share one lock
// and one data dir, and launching dev knocks out / races the installed copy.
// Must run before requestSingleInstanceLock(), which is keyed off userData.
if (!app.isPackaged && !isSmokeTest) {
  app.setName('shellsight-dev')
  app.setPath('userData', join(app.getPath('appData'), 'shellsight-dev'))
}

const hasSingleInstanceLock = isSmokeTest || app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) app.quit()

if (isSmokeTest) {
  app.setPath(
    'userData',
    process.env['SHELLSIGHT_SMOKE_USER_DATA'] ??
      mkdtempSync(join(tmpdir(), 'shellsight-smoke-')),
  )
}

const pty = new PtyManager()
const watcher = new Watcher()
const scheduler = new SchedulerManager(
  () => loadSettings(),
  async (projectPath) =>
    (await listProjects()).some((project) => project.path === projectPath),
)

// Keep the app alive on stray JS-level errors. (Native aborts from addons —
// e.g. node-pty's ThreadSafeFunction — bypass these and can't be caught here;
// those are prevented at the source in pty.ts by never throwing in callbacks.)
process.on('uncaughtException', (err) => {
  console.error('[main] uncaughtException:', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandledRejection:', reason)
})

function logAsyncFailure(scope: string, promise: Promise<unknown>): void {
  void promise.catch((err) => console.error(`[${scope}] failed:`, err))
}

// Persisted, single-source-of-truth zoom for the View-menu shortcuts. Mirrors
// the Appearance dropdown (which goes through settings:set); both end up
// applying to the same webContents and saving the same value. Broadcasting a
// settings change keeps any open Settings panel's dropdown in sync.
function changeZoom(kind: 'in' | 'out' | 'reset'): void {
  void (async () => {
    const settings = await loadSettings()
    const current = clampZoom(settings.zoomFactor ?? DEFAULT_ZOOM)
    const next =
      kind === 'reset' ? DEFAULT_ZOOM : stepZoom(current, kind === 'in' ? 1 : -1)
    if (next === current) return
    await saveSettings({ zoomFactor: next })
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.setZoomFactor(next)
    }
    watcher.emit('change', { kind: 'settings' } satisfies ChangeEvent)
  })().catch((err) => console.error('[main] zoom change failed:', err))
}

// Only safe external protocols ever leave the app; everything else is dropped.
function openExternal(url: string): void {
  try {
    const parsed = new URL(url)
    if (['https:', 'http:', 'mailto:'].includes(parsed.protocol)) {
      void shell.openExternal(url)
    }
  } catch {
    /* deny malformed URLs */
  }
}

// Belt-and-braces: guard every webContents ever created (not just the main
// window), so a future second window can't ship unhardened by accident.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    event.preventDefault()
    openExternal(url)
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

// Registered once at module scope — createWindow() can run again after all
// windows close (macOS dock activate), and per-call listeners would leak.
if (process.platform === 'darwin') {
  nativeTheme.on('updated', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.setBackgroundColor('#00000000')
    mainWindow.setVibrancy(
      nativeTheme.prefersReducedTransparency ? null : 'under-window',
    )
  })
}

function createWindow(): void {
  // On macOS use native "under-window" vibrancy so the left pane blurs the
  // desktop/windows behind it. If macOS Reduce Transparency is enabled, vibrancy
  // renders as a solid material, so fall back to a transparent window instead.
  const isMac = process.platform === 'darwin'
  const useNativeVibrancy = isMac && !nativeTheme.prefersReducedTransparency
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: isMac ? '#00000000' : '#171717',
    transparent: isMac,
    vibrancy: useNativeVibrancy ? 'under-window' : undefined,
    visualEffectState: useNativeVibrancy ? 'active' : undefined,
    titleBarStyle: 'hiddenInset',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
    },
  })

  if (isMac) {
    mainWindow.setBackgroundColor('#00000000')
  }

  mainWindow.on('ready-to-show', () => {
    if (isMac) {
      const nextVibrancy = nativeTheme.prefersReducedTransparency
        ? null
        : 'under-window'
      mainWindow?.setBackgroundColor('#00000000')
      mainWindow?.setVibrancy(nextVibrancy)
      console.info(
        `[window] frosted sidebar material: ${
          nextVibrancy ?? 'transparent fallback'
        }`,
      )
    }
    mainWindow?.show()
  })

  // Re-apply the saved window zoom on every load. setZoomFactor is per
  // webContents and resets on reload (e.g. dev HMR), so this has to run each
  // time the document finishes loading, not just once.
  mainWindow.webContents.on('did-finish-load', () => {
    void loadSettings()
      .then((settings) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.setZoomFactor(
            clampZoom(settings.zoomFactor ?? DEFAULT_ZOOM),
          )
        }
      })
      .catch((err) => console.error('[main] apply zoom failed:', err))
  })

  if (isSmokeTest) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => app.quit(), 500)
    })
  }

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    logAsyncFailure('renderer loadURL', mainWindow.loadURL(devUrl))
  } else {
    logAsyncFailure(
      'renderer loadFile',
      mainWindow.loadFile(join(__dirname, '../renderer/index.html')),
    )
  }
}

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return

  // Recover the user's real PATH without holding the first window hostage to a
  // slow shell profile. IPC paths that need a CLI await this promise.
  const startupReady = applyLoginShellPath()

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) =>
    cb(false),
  )
  session.defaultSession.setPermissionCheckHandler(() => false)

  registerIpc({
    pty,
    watcher,
    scheduler,
    getWindow: () => mainWindow,
    startupReady,
  })
  if (!isSmokeTest) {
    watcher.start()
  }
  createWindow()
  installAppMenu({
    devTools: !app.isPackaged,
    onZoomIn: () => changeZoom('in'),
    onZoomOut: () => changeZoom('out'),
    onZoomReset: () => changeZoom('reset'),
  })
  if (!isSmokeTest) disposeAutoUpdater = initAutoUpdater(() => mainWindow)
  await startupReady
  if (!isSmokeTest) logAsyncFailure('scheduler startAll', scheduler.startAll())

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((err) => {
  console.error('[main] app startup failed:', err)
})

app.on('window-all-closed', () => {
  // The owning renderer is gone, so kill its ptys (avoids orphans). Safe here:
  // the Node env isn't being torn down, so a final pty callback can't abort.
  pty.killAll()
  if (process.platform !== 'darwin') app.quit()
})

// Quit is where the SIGABRT lived: Electron's graceful shutdown frees the Node
// environment and, while draining libuv, a node-pty ThreadSafeFunction callback
// from a still-dying pty fires into the half-destroyed env → napi_throw fails →
// std::terminate → abort. We can't make that teardown safe, so we sidestep it:
// kill the ptys, give them a brief moment, then hard-exit (process.exit) which
// skips the FreeEnvironment path entirely.
let isQuitting = false
app.on('before-quit', (e) => {
  if (isQuitting) return
  isQuitting = true
  e.preventDefault()
  try {
    pty.killAll() // disposes each pty's JS listeners, then SIGHUPs the process
  } catch {
    /* ignore */
  }
  try {
    scheduler.stopAll()
  } catch {
    /* ignore */
  }
  disposeAutoUpdater()
  logAsyncFailure('watcher stop', watcher.stop())
  // Let SIGHUP propagate so child CLIs can flush, then terminate hard.
  setTimeout(() => app.exit(0), 200)
})
