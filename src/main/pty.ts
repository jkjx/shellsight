import { spawn, IDisposable, IPty } from 'node-pty'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { PaneActivityStatus, Provider } from '../shared/types.js'
import { claudeBackgroundHandle } from './claude-background.js'
import { cleanEnv } from './env.js'
import { spawnSpec } from './providers.js'
import { ShellMarkerParser } from './shell-markers.js'
import { ensureZshIntegrationDir } from './shell-integration.js'
import { loadSettings } from './store.js'
import { resolveOnPath } from './which.js'

interface Pane {
  id: string
  pty: IPty
  provider: Provider
  projectPath: string
  resumedSessionId?: string
  /** node-pty event subscriptions — disposed before kill to stop callbacks
   *  firing into a tearing-down napi env (the SIGABRT crash). */
  disposables: IDisposable[]
  idleTimer?: NodeJS.Timeout
  status: PaneActivityStatus
  lastOutputAt?: number
  /** Set for shell panes with integration: reads OSC 633 command markers out
   *  of the output stream so the session can be auto-titled. */
  markerParser?: ShellMarkerParser
  /** Most recent working directory reported by the shell (OSC 7). */
  cwd?: string
  /** Set once we've torn this pane down; guards against double-dispose and
   *  late exit callbacks. */
  disposed: boolean
}

// Themes with a light background — keep in sync with TERMINAL_THEMES in
// src/renderer/util/terminal-themes.ts.
const LIGHT_TERMINAL_THEMES = new Set(['solarized-light'])

export class PtyManager extends EventEmitter {
  private panes = new Map<string, Pane>()
  private readonly idleMs = 1500

  async start(opts: {
    provider: Provider
    projectPath: string
    resumeSessionId?: string
    forkSession?: boolean
    cols: number
    rows: number
  }): Promise<string> {
    const id = randomUUID()
    const settings = await loadSettings()
    const spec = await spawnSpec(
      opts.provider,
      opts.resumeSessionId,
      settings,
      opts.forkSession,
    )
    const { cmd } = spec
    let { args } = spec
    const resolvedCmd = await resolveOnPath(cmd)
    // A Claude session still running in the background (`claude --bg`, or one
    // sent there from the TUI) refuses `--resume`; attach to it instead.
    // Closing the pane then just detaches — the session keeps running. A fork
    // works on a background session as-is, so it skips this.
    if (
      opts.provider === 'claude' &&
      opts.resumeSessionId &&
      !opts.forkSession &&
      resolvedCmd
    ) {
      const handle = await claudeBackgroundHandle(
        resolvedCmd,
        opts.resumeSessionId,
      )
      if (handle) args = ['attach', handle]
    }
    if (!resolvedCmd) {
      throw new Error(
        `Command not found or not executable: ${cmd}. Set the full path in Settings → Providers.`,
      )
    }

    const cols = Math.max(opts.cols | 0, 20)
    const rows = Math.max(opts.rows | 0, 5)

    // For our own zsh shell panes, install command-marker integration via
    // ZDOTDIR so we can auto-title the session from what the user runs. Only
    // zsh understands ZDOTDIR, so this is a no-op (harmless env) for other
    // shells, and we only attach a marker parser when integration is active.
    let integrationEnv: NodeJS.ProcessEnv = {}
    let markerParser: ShellMarkerParser | undefined
    if (opts.provider === 'shell' && /(?:^|\/)zsh$/.test(resolvedCmd)) {
      try {
        const dir = await ensureZshIntegrationDir()
        integrationEnv = {
          ZDOTDIR: dir,
          USER_ZDOTDIR: process.env['ZDOTDIR'] ?? '',
        }
        markerParser = new ShellMarkerParser()
      } catch (err) {
        console.error('[pty] shell integration setup failed:', err)
      }
    }

    const pty = spawn(resolvedCmd, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: opts.projectPath,
      env: {
        ...cleanEnv(process.env),
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        // Tell background-aware CLIs (codex, vim, …) which polarity the
        // terminal theme has. Some CLIs trust COLORFGBG over OSC 11 queries,
        // so it must match the renderer's active theme or they pick palettes
        // that are unreadable on the real background. 15;0 = light-on-dark,
        // 0;15 = dark-on-light.
        COLORFGBG: LIGHT_TERMINAL_THEMES.has(settings.terminalTheme ?? '')
          ? '0;15'
          : '15;0',
        ...integrationEnv,
      },
    })

    // CRITICAL: these callbacks run inside node-pty's native ThreadSafeFunction
    // dispatch (off the libuv loop). If a callback throws, node-addon-api tries
    // to convert it via ThrowAsJavaScriptException(), which — in a threadsafe
    // context with no JS frame to catch it — becomes a raw C++ throw and aborts
    // the whole process (SIGABRT). A JS try/catch here is the only thing that
    // can stop it; process.on('uncaughtException') cannot catch a native abort.
    const onData = pty.onData((chunk) => {
      try {
        this.markActivity(id, 'busy', Date.now())
        this.emit('data', id, chunk)
        const pane = this.panes.get(id)
        if (pane?.markerParser) {
          for (const marker of pane.markerParser.push(chunk)) {
            if (marker.type === 'cwd') {
              pane.cwd = marker.value
            } else if (marker.type === 'command') {
              this.emit('command', id, {
                command: marker.value,
                cwd: pane.cwd,
              })
            }
          }
        }
      } catch (err) {
        console.error(`[pty] data handler threw for pane ${id}:`, err)
      }
    })
    const onExit = pty.onExit(({ exitCode }) => {
      const pane = this.panes.get(id)
      if (!pane || pane.disposed) return // already torn down by kill()
      this.teardown(id)
      try {
        this.emit('exit', id, exitCode)
      } catch (err) {
        console.error(`[pty] exit handler threw for pane ${id}:`, err)
      }
    })

    this.panes.set(id, {
      id,
      pty,
      provider: opts.provider,
      projectPath: opts.projectPath,
      resumedSessionId: opts.resumeSessionId,
      disposables: [onData, onExit],
      disposed: false,
      status: 'starting',
      markerParser,
    })
    this.emitActivity(id, 'starting')
    return id
  }

  private emitActivity(
    paneId: string,
    status: PaneActivityStatus,
    lastOutputAt?: number,
  ): void {
    try {
      this.emit('activity', paneId, {
        paneId,
        status,
        lastOutputAt,
        changedAt: Date.now(),
      })
    } catch (err) {
      console.error(`[pty] activity handler threw for pane ${paneId}:`, err)
    }
  }

  private markActivity(
    paneId: string,
    status: PaneActivityStatus,
    lastOutputAt?: number,
  ): void {
    const pane = this.panes.get(paneId)
    if (!pane || pane.disposed) return
    if (pane.idleTimer) clearTimeout(pane.idleTimer)
    if (lastOutputAt) pane.lastOutputAt = lastOutputAt
    if (pane.status !== status) {
      pane.status = status
      this.emitActivity(paneId, status, pane.lastOutputAt)
    }
    if (status === 'busy') {
      pane.idleTimer = setTimeout(() => {
        const cur = this.panes.get(paneId)
        if (!cur || cur.disposed) return
        cur.idleTimer = undefined
        if (cur.status !== 'idle') {
          cur.status = 'idle'
          this.emitActivity(paneId, 'idle', cur.lastOutputAt)
        }
      }, this.idleMs)
    }
  }

  write(paneId: string, data: string): void {
    const pane = this.panes.get(paneId)
    if (!pane || pane.disposed) return
    try {
      pane.pty.write(data)
    } catch {
      /* pty may be exiting — writing to a dead fd throws EIO */
    }
  }

  resize(paneId: string, cols: number, rows: number): void {
    const pane = this.panes.get(paneId)
    if (!pane || pane.disposed) return
    try {
      pane.pty.resize(Math.max(cols, 1), Math.max(rows, 1))
    } catch {
      /* pty may already be exiting */
    }
  }

  /** Dispose node-pty listeners + drop the pane, WITHOUT killing the process.
   *  Called from the exit callback (process already gone). */
  private teardown(paneId: string): void {
    const pane = this.panes.get(paneId)
    if (!pane) return
    pane.disposed = true
    for (const d of pane.disposables) {
      try {
        d.dispose()
      } catch {
        /* already disposed */
      }
    }
    if (pane.idleTimer) clearTimeout(pane.idleTimer)
    this.emitActivity(paneId, 'exited', pane.lastOutputAt)
    this.panes.delete(paneId)
  }

  kill(paneId: string): void {
    const pane = this.panes.get(paneId)
    if (!pane) return
    // Dispose listeners FIRST so the dying pty's final data/exit events never
    // call back into JS while we (or the app) are tearing down. This is the
    // fix for the quit-time SIGABRT in ThreadSafeFunction::CallJS.
    pane.disposed = true
    for (const d of pane.disposables) {
      try {
        d.dispose()
      } catch {
        /* already disposed */
      }
    }
    if (pane.idleTimer) clearTimeout(pane.idleTimer)
    try {
      pane.pty.kill()
    } catch {
      /* already dead */
    }
    this.panes.delete(paneId)
    this.emitActivity(paneId, 'exited', pane.lastOutputAt)
    // The pty's own onExit was disposed above, so no real exit event will ever
    // reach the renderer — emit a synthetic one so its per-pane routing (and
    // any buffered data) is cleaned up.
    try {
      this.emit('exit', paneId, 0)
    } catch (err) {
      console.error(`[pty] exit handler threw for pane ${paneId}:`, err)
    }
  }

  killAll(): void {
    for (const id of Array.from(this.panes.keys())) this.kill(id)
  }
}
