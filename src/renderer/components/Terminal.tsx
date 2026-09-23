import { useEffect, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import type { ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import type { Provider, Settings } from '@shared/types'
import { api } from '../api'
import { terminalColorQueryResponse } from '../util/terminal-colors'
import { resolveTerminalTheme } from '../util/terminal-themes'
import { ProviderIcon, providerLabel } from './ProviderIcon'
import {
  EXPLORER_DRAG_TYPE,
  formatDroppedPaths,
  parseExplorerDragPaths,
  resolveProjectPath,
} from '../util/dropped-paths'
import {
  TERMINAL_FILE_PATH_REGEX,
  TERMINAL_RELATIVE_PATH_REGEX,
  TERMINAL_BARE_FILENAME_REGEX,
  TERMINAL_ELLIPSIS_PATH_REGEX,
  classifyTerminalLink,
  stripEllipsisPrefix,
  stripLineColumnSuffix,
} from '../util/terminal-links'
import { registerFilePathLinks } from '../util/terminal-file-links'
import { detectAwaitingInput } from '../util/terminal-prompt'
import {
  onPtyDataForPane,
  onPtyExitForPane,
  preparePtyDataRouting,
} from '../util/pty-events'

interface Props {
  provider: Provider
  projectPath: string
  /** Resume an existing session of this provider. */
  resumeSessionId?: string
  /** Branch a copy of resumeSessionId instead of continuing it (Claude). */
  forkSession?: boolean
  /** Whether this terminal is currently visible to the user. */
  active: boolean
  settings: Settings
  /** Called when the underlying pty exits (or is killed). */
  onExit?: () => void
  /** Called once the pty is spawned and its paneId is known. */
  onPaneId?: (paneId: string) => void
  /** Called when the pane starts/stops waiting at a user prompt (e.g. an
   *  approval request), detected by scanning the rendered terminal screen. */
  onWaitingChange?: (paneId: string, waiting: boolean) => void
}

// Highlight colors for in-terminal search matches. The search addon can't
// override the matched text's foreground color, so the highlight background
// must contrast with the theme's *foreground*: dark backdrops under light
// text (dark themes), light backdrops under dark text (light themes).
function searchDecorations(theme: ITheme) {
  const light = isLightBackground(theme.background)
  return light
    ? {
        matchBackground: '#ffe9a8',
        matchOverviewRuler: '#b58900',
        activeMatchBackground: '#ffc04d',
        activeMatchColorOverviewRuler: '#cb4b16',
      }
    : {
        matchBackground: '#264f78',
        matchOverviewRuler: theme.brightBlue ?? '#9bbfe6',
        activeMatchBackground: '#6e5300',
        activeMatchColorOverviewRuler: theme.yellow ?? '#f6c177',
      }
}

function isLightBackground(hex: string | undefined): boolean {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 140
}

// Open a link clicked in the terminal: web/mail URLs go to the default
// browser, filesystem paths and file:// URLs reveal in Finder. Used by all
// three of xterm's link surfaces — OSC 8 hyperlinks, auto-detected URLs, and
// our file-path provider — so they behave identically.
function activateTerminalLink(uri: string): void {
  const target = classifyTerminalLink(uri)
  const op =
    target.kind === 'file'
      ? api.revealPath(target.value)
      : api.openExternal(target.value)
  void op.catch((err: unknown) =>
    console.error('[terminal] open link failed:', err),
  )
}

export function Terminal({
  provider,
  projectPath,
  resumeSessionId,
  forkSession,
  active,
  settings,
  onExit,
  onPaneId,
  onWaitingChange,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  // Latest resolved theme, read by the OSC color-query handler (which lives in
  // the lifecycle effect and must see live theme changes without restarting).
  const themeRef = useRef<ITheme>(resolveTerminalTheme(settings.terminalTheme))
  const [search, setSearch] = useState<{
    open: boolean
    term: string
    caseSensitive: boolean
    index: number
    count: number
  }>({ open: false, term: '', caseSensitive: false, index: 0, count: 0 })
  const activeRef = useRef(active)
  const flushPendingRef = useRef<() => void>(() => {})
  const resizeActiveRef = useRef<() => void>(() => {})
  const performanceSettingsRef = useRef({
    inactivePaneBufferKb: settings.inactivePaneBufferKb ?? 500,
    batchTerminalWrites: settings.batchTerminalWrites ?? true,
    scanInactivePanesForPrompts:
      settings.scanInactivePanesForPrompts ?? false,
  })
  const [starting, setStarting] = useState(true)
  // Set when the session never started; shown as a banner with Retry/Close.
  const [failure, setFailure] = useState<string | null>(null)
  // Bumped by Retry to rerun the whole pty lifecycle.
  const [attempt, setAttempt] = useState(0)
  // Keep latest callbacks in refs so they don't retrigger the lifecycle effect.
  const onExitRef = useRef(onExit)
  const onPaneIdRef = useRef(onPaneId)
  const onWaitingChangeRef = useRef(onWaitingChange)
  useEffect(() => {
    onExitRef.current = onExit
    onPaneIdRef.current = onPaneId
    onWaitingChangeRef.current = onWaitingChange
  })

  useEffect(() => {
    activeRef.current = active
    if (active) {
      flushPendingRef.current()
      resizeActiveRef.current()
      termRef.current?.focus()
    }
  }, [active])

  useEffect(() => {
    const next = {
      inactivePaneBufferKb: settings.inactivePaneBufferKb ?? 500,
      batchTerminalWrites: settings.batchTerminalWrites ?? true,
      scanInactivePanesForPrompts:
        settings.scanInactivePanesForPrompts ?? false,
    }
    performanceSettingsRef.current = next
    if (!activeRef.current && next.scanInactivePanesForPrompts) {
      flushPendingRef.current()
    }
  }, [
    settings.inactivePaneBufferKb,
    settings.batchTerminalWrites,
    settings.scanInactivePanesForPrompts,
  ])

  useEffect(() => {
    if (!hostRef.current) return
    let disposed = false
    setStarting(true)
    setFailure(null)

    const term = new XTerm({
      theme: resolveTerminalTheme(settings.terminalTheme),
      fontFamily: `"${settings.terminalFont}", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`,
      fontSize: settings.terminalFontSize,
      lineHeight: 1.25,
      cursorBlink: true,
      cursorStyle: 'bar',
      allowProposedApi: true,
      scrollback: settings.terminalScrollback ?? 3000,
      // OSC 8 hyperlinks (the escape-sequence links providers emit). Without a
      // handler, clicking one does nothing. allowNonHttpProtocols lets file://
      // links through; activateTerminalLink validates the scheme either way.
      linkHandler: {
        activate: (_event, uri) => activateTerminalLink(uri),
        allowNonHttpProtocols: true,
      },
    })
    const fit = new FitAddon()
    const searchAddon = new SearchAddon()
    termRef.current = term
    fitRef.current = fit
    searchRef.current = searchAddon
    // Unicode 11 widths: without this xterm measures emoji/CJK glyphs with the
    // older Unicode 6 table, disagreeing with what modern shells/agents assume
    // and producing exactly the cursor-misalignment/wrapping artifacts this
    // pane is prone to. Needs allowProposedApi (set above). Disposed with term.
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.loadAddon(fit)
    term.loadAddon(searchAddon)
    // Keep the search bar's match counter in sync with xterm's results.
    const searchResultsSub = searchAddon.onDidChangeResults(
      ({ resultIndex, resultCount }) => {
        if (disposed) return
        // resultIndex is -1 when there's no active match; show it 1-based.
        setSearch((s) => ({
          ...s,
          index: resultCount === 0 ? 0 : resultIndex + 1,
          count: resultCount,
        }))
      },
    )
    // Auto-detected web URLs printed as plain text. The default handler calls
    // window.open(), which Electron's window-open handler denies — so links
    // silently do nothing. Route clicks through our IPC bridge instead.
    // WebLinksAddon validates each match with `new URL()`, so it only ever
    // surfaces real URLs — file paths are handled by our own provider below.
    term.loadAddon(
      new WebLinksAddon((_event, uri) => activateTerminalLink(uri)),
    )
    // Filesystem paths. WebLinksAddon can't do these — its `new URL()` check
    // discards every non-URL match — so we register a custom link provider.
    // Absolute (`/x`, `~/x`, `file://`) reveal directly; project-relative
    // (`docs/NOTES.md`) and bare filenames (`NOTES.md`) carry no location, so
    // they're resolved by searching this session's project for a match. A bare
    // filename can live in any subdirectory, so joining onto the root isn't
    // enough — the main process walks the project to find the real file.
    const revealProjectToken = (uri: string) => {
      // Drop a leading `…/` abbreviation marker (agents shorten long paths) so
      // the project search sees a real relative tail / basename.
      const token = stripEllipsisPrefix(stripLineColumnSuffix(uri))
      void api
        .revealTerminalPath(projectPath, token)
        .catch((err: unknown) =>
          console.error('[terminal] reveal project path failed:', err),
        )
    }
    const fileLinks = registerFilePathLinks(term, [
      { regex: TERMINAL_FILE_PATH_REGEX, activate: activateTerminalLink },
      { regex: TERMINAL_RELATIVE_PATH_REGEX, activate: revealProjectToken },
      { regex: TERMINAL_BARE_FILENAME_REGEX, activate: revealProjectToken },
      { regex: TERMINAL_ELLIPSIS_PATH_REGEX, activate: revealProjectToken },
    ])

    term.open(hostRef.current)
    try {
      fit.fit()
    } catch {
      /* host may not be sized yet */
    }
    term.focus()

    // Subscribe FIRST. Initial events that arrive before paneId is known
    // are buffered and flushed after spawn resolves.
    let paneId: string | null = null
    let startedAt = 0
    let sawData = false
    let readyTimer: ReturnType<typeof setTimeout> | undefined
    let pendingChunks: string[] = []
    let pendingBytes = 0
    let droppedPendingBytes = 0
    let activeWriteChunks: string[] = []
    let activeWriteFrame: number | undefined
    let activeWriteTimer: ReturnType<typeof setTimeout> | undefined
    const oscHandlers = [10, 11].map((ident) =>
      term.parser.registerOscHandler(ident, (data) => {
        const response = terminalColorQueryResponse(ident, data, {
          foreground: themeRef.current.foreground,
          background: themeRef.current.background,
        })
        if (!response) return false
        if (paneId) api.ptyWrite(paneId, response)
        return true
      }),
    )
    // Dismiss the loading overlay exactly once — on first real output, or via
    // the fallback timer. Resuming codex/claude can take a couple of seconds;
    // dropping the overlay at spawn time leaves a blank pane with a bare cursor.
    const markReady = () => {
      if (readyTimer) {
        clearTimeout(readyTimer)
        readyTimer = undefined
      }
      if (!disposed) setStarting(false)
    }

    // Watch for the agent stalling at a prompt (e.g. an approval request) and
    // report the transitions so the sidebar can swap its "working" dot for a
    // "needs you" one. We scan the rendered screen rather than the raw byte
    // stream: when the user answers, the TUI repaints and the markers vanish,
    // which flips the state back off on its own. Debounced because a single
    // prompt arrives as a flurry of redraw writes, and xterm parses writes
    // asynchronously — the delay lets the screen settle before we read it.
    let waiting = false
    let scanTimer: ReturnType<typeof setTimeout> | undefined
    const reportWaiting = (next: boolean) => {
      if (next === waiting) return
      waiting = next
      if (paneId) onWaitingChangeRef.current?.(paneId, next)
    }
    const scanForPrompt = () => {
      if (
        disposed ||
        !paneId ||
        (!activeRef.current &&
          !performanceSettingsRef.current.scanInactivePanesForPrompts)
      )
        return
      const buf = term.buffer.active
      const lines: string[] = []
      // baseY addresses the live screen the agent is drawing on; viewportY
      // tracks the user's scroll position and would scan stale history
      // whenever they scroll back.
      for (let i = 0; i < term.rows; i++) {
        const line = buf.getLine(buf.baseY + i)
        if (line) lines.push(line.translateToString(true))
      }
      reportWaiting(detectAwaitingInput(lines.join('\n')))
    }
    const scheduleScan = () => {
      if (
        !activeRef.current &&
        !performanceSettingsRef.current.scanInactivePanesForPrompts
      )
        return
      if (scanTimer) clearTimeout(scanTimer)
      scanTimer = setTimeout(scanForPrompt, 200)
    }

    const appendPending = (data: string) => {
      pendingChunks.push(data)
      pendingBytes += data.length
      const maxPendingBytes =
        performanceSettingsRef.current.inactivePaneBufferKb * 1024
      while (pendingBytes > maxPendingBytes && pendingChunks.length > 0) {
        const dropped = pendingChunks.shift() ?? ''
        pendingBytes -= dropped.length
        droppedPendingBytes += dropped.length
      }
    }

    const flushActiveWrites = () => {
      if (activeWriteFrame != null) {
        window.cancelAnimationFrame(activeWriteFrame)
        activeWriteFrame = undefined
      }
      if (activeWriteTimer != null) {
        clearTimeout(activeWriteTimer)
        activeWriteTimer = undefined
      }
      if (disposed || activeWriteChunks.length === 0) return
      term.write(activeWriteChunks.join(''))
      activeWriteChunks = []
      scheduleScan()
    }
    const writeActive = (data: string) => {
      activeWriteChunks.push(data)
      if (!performanceSettingsRef.current.batchTerminalWrites) {
        // Drain anything still queued for a frame first, so output order is
        // preserved if batching is toggled off mid-stream.
        flushActiveWrites()
        return
      }
      if (activeWriteFrame != null || activeWriteTimer != null) return
      if (document.visibilityState === 'hidden') {
        // rAF never fires while the window is hidden/occluded — without this
        // fallback, chunks pile up unboundedly and prompt detection stalls
        // until the window is shown again. Background timers are throttled
        // but they do fire.
        activeWriteTimer = setTimeout(flushActiveWrites, 0)
      } else {
        activeWriteFrame = window.requestAnimationFrame(flushActiveWrites)
      }
    }
    const onVisibilityChange = () => {
      // A frame scheduled just before the window hid will never fire; hand
      // its chunks to a timer flush.
      if (document.visibilityState === 'hidden' && activeWriteFrame != null) {
        window.cancelAnimationFrame(activeWriteFrame)
        activeWriteFrame = undefined
        activeWriteTimer = setTimeout(flushActiveWrites, 0)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const flushPending = () => {
      if (disposed || !paneId || pendingChunks.length === 0) return
      if (droppedPendingBytes > 0) {
        // Dropped chunks can slice an escape sequence mid-stream, leaving the
        // parser inheriting state whose reset was discarded. Restore sane text
        // attributes + cursor visibility before the surviving output.
        term.write(
          `\x1b[0m\x1b[?25h\r\n\x1b[33mShellSight skipped ${Math.round(
            droppedPendingBytes / 1024,
          )} KB of output while this pane was inactive.\x1b[0m\r\n`,
        )
      }
      writeActive(pendingChunks.join(''))
      pendingChunks = []
      pendingBytes = 0
      droppedPendingBytes = 0
    }
    flushPendingRef.current = flushPending

    const handlePtyData = (data: string) => {
      if (!sawData) {
        sawData = true
        markReady()
      }
      if (activeRef.current) {
        flushPending()
        writeActive(data)
      } else if (performanceSettingsRef.current.scanInactivePanesForPrompts) {
        writeActive(data)
      } else {
        appendPending(data)
      }
    }

    let offData = () => {}
    let offExit = () => {}
    const handlePtyExit = (e: { exitCode: number }) => {
      // A pane that dies almost immediately with a non-zero code never really
      // started. Keep it open with a failure banner (and whatever error the
      // CLI printed) instead of silently closing the pane and snapping focus
      // back to the previous one (which looks like "every session I open just
      // shows the last shell").
      const elapsed = startedAt ? Date.now() - startedAt : 0
      if (elapsed < 2000 && e.exitCode !== 0) {
        markReady()
        flushPending()
        setFailure(
          sawData
            ? `${providerLabel(provider)} exited with code ${e.exitCode} — see its message above.`
            : `${providerLabel(provider)} exited immediately (code ${e.exitCode}) ` +
                `without output. Run the same command in a normal terminal to ` +
                `see its full error.`,
        )
        return
      }
      onExitRef.current?.()
    }

    const inputSub = term.onData((data) => {
      if (paneId) api.ptyWrite(paneId, data)
    })

    // Shift+Enter should insert a newline in the provider's input box rather
    // than submit. The modern way CLIs distinguish the two is the kitty keyboard
    // protocol (Shift+Enter -> "\x1b[13;2u"), but xterm.js 5.5.0 has no kitty
    // support, so it never answers the providers' capability probe and they all
    // fall back to legacy mode — where plain Enter and Shift+Enter emit the same
    // byte ("\r") and can't be told apart. Intercept the shifted variant and
    // send LF ("\n", i.e. Ctrl+J) instead: it's the one sequence Claude Code,
    // Codex, and opencode all treat as "insert newline" in legacy terminals.
    // Returning false stops xterm from also emitting its default CR.
    term.attachCustomKeyEventHandler((e) => {
      // Cmd/Ctrl+F opens the in-terminal search bar. Swallow it so the byte
      // never reaches the pty and the browser's own find doesn't trigger.
      if (
        e.type === 'keydown' &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === 'f' || e.key === 'F')
      ) {
        e.preventDefault()
        setSearch((s) => ({ ...s, open: true }))
        return false
      }
      if (e.key === 'Enter' && e.shiftKey) {
        // Emit the newline once, on keydown. The matching keypress event must be
        // swallowed too: xterm's keypress path would otherwise emit a bare CR
        // ("\r"), which every CLI reads as "submit" and which cancels out the
        // newline. preventDefault() stops the browser from generating that
        // keypress at all; returning false stops xterm from processing the
        // keydown/keypress itself.
        if (e.type === 'keydown' && paneId) api.ptyWrite(paneId, '\n')
        e.preventDefault()
        return false
      }
      return true
    })

    // Last geometry actually pushed to the pty. Re-fitting on focus computes the
    // same cols/rows (inactive panes keep full layout via visibility:hidden), and
    // resizing a pty to its current size still sends SIGWINCH — which makes the
    // agent's TUI repaint, emitting output that flips the pane to "busy" and
    // flickers the running dot. Skip the resize when nothing changed.
    let sentCols = 0
    let sentRows = 0
    const resize = () => {
      if (!activeRef.current) return
      try {
        fit.fit()
        if (
          paneId &&
          term.cols > 0 &&
          term.rows > 0 &&
          (term.cols !== sentCols || term.rows !== sentRows)
        ) {
          sentCols = term.cols
          sentRows = term.rows
          api.ptyResize(paneId, term.cols, term.rows)
        }
      } catch {
        /* ignore */
      }
    }
    resizeActiveRef.current = resize
    const ro = new ResizeObserver(resize)
    ro.observe(hostRef.current)

    const refocus = () => term.focus()
    const host = hostRef.current
    host.addEventListener('click', refocus)
    // Accept both OS file drops (Finder) and drags from the in-app explorer.
    // Finder drops carry real `File`s under the 'Files' type; explorer drags
    // carry project-relative paths under our custom MIME type, which we resolve
    // against this session's project root.
    const canDrop = (dt: DataTransfer | null) =>
      !!dt && (dt.types.includes('Files') || dt.types.includes(EXPLORER_DRAG_TYPE))
    const onDragOver = (event: DragEvent) => {
      if (!canDrop(event.dataTransfer)) return
      event.preventDefault()
      // 'copy' is valid for OS files and for explorer drags (effectAllowed
      // 'copyMove') — dropping into the terminal copies a path reference, it
      // never moves the file.
      event.dataTransfer!.dropEffect = 'copy'
    }
    const onDrop = (event: DragEvent) => {
      const dt = event.dataTransfer
      if (!canDrop(dt)) return
      event.preventDefault()
      if (!paneId) return
      const paths = dt!.types.includes('Files')
        ? Array.from(dt!.files, (file) => api.getPathForFile(file))
        : parseExplorerDragPaths(dt!.getData(EXPLORER_DRAG_TYPE)).map((rel) =>
            resolveProjectPath(projectPath, rel),
          )
      const text = formatDroppedPaths(paths)
      if (!text) return
      api.ptyWrite(paneId, text)
      term.focus()
    }
    host.addEventListener('dragover', onDragOver)
    host.addEventListener('drop', onDrop)

    preparePtyDataRouting()
    const startCols = term.cols
    const startRows = term.rows
    void api
      .ptyStart({
        provider,
        projectPath,
        resumeSessionId,
        forkSession,
        cols: startCols,
        rows: startRows,
      })
      .then((res) => {
        if (disposed) {
          api.ptyKill(res.paneId)
          return
        }
        paneId = res.paneId
        startedAt = Date.now()
        // Seed the dedupe with the geometry the pty was spawned with (main
        // clamps to ≥20×5), so the post-spawn resize() below doesn't fire a
        // redundant SIGWINCH when nothing changed.
        sentCols = Math.max(startCols, 20)
        sentRows = Math.max(startRows, 5)
        onPaneIdRef.current?.(res.paneId)
        // Keep the overlay up until the session paints something. Fall back
        // after a few seconds so a provider that genuinely stays silent up
        // front doesn't leave the spinner stuck forever.
        readyTimer = setTimeout(markReady, 8000)
        // The ResizeObserver's initial callback can fire while paneId is still
        // null — fitting the display but skipping the pty resize. Re-sync now
        // that paneId is known so the pty's column count matches what xterm is
        // actually rendering.
        resize()
        offData = onPtyDataForPane(res.paneId, handlePtyData)
        offExit = onPtyExitForPane(res.paneId, handlePtyExit)
      })
      .catch((err: unknown) => {
        // Surface the failure in the pane instead of leaving it blank.
        const msg = err instanceof Error ? err.message : String(err)
        console.error('[terminal] ptyStart failed:', err)
        markReady()
        if (!disposed) setFailure(msg)
      })

    return () => {
      disposed = true
      if (readyTimer) clearTimeout(readyTimer)
      if (scanTimer) clearTimeout(scanTimer)
      if (activeWriteFrame != null) window.cancelAnimationFrame(activeWriteFrame)
      if (activeWriteTimer != null) clearTimeout(activeWriteTimer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      reportWaiting(false)
      if (paneId) api.ptyKill(paneId)
      offData()
      offExit()
      inputSub.dispose()
      searchResultsSub.dispose()
      fileLinks.dispose()
      searchRef.current = null
      for (const handler of oscHandlers) handler.dispose()
      ro.disconnect()
      host.removeEventListener('click', refocus)
      host.removeEventListener('dragover', onDragOver)
      host.removeEventListener('drop', onDrop)
      termRef.current = null
      fitRef.current = null
      flushPendingRef.current = () => {}
      resizeActiveRef.current = () => {}
      term.dispose()
    }
    // Note: onExit/onPaneId intentionally excluded — they're held via refs so
    // identity churn in the parent doesn't retrigger the entire lifecycle.
    // Font settings are applied by the small effect below; adding them here
    // would restart and kill the pty just because the user changed typography.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    provider,
    projectPath,
    resumeSessionId,
    forkSession,
    attempt,
  ])

  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.fontFamily = `"${settings.terminalFont}", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`
    term.options.fontSize = settings.terminalFontSize
    term.options.scrollback = settings.terminalScrollback ?? 3000
    const theme = resolveTerminalTheme(settings.terminalTheme)
    themeRef.current = theme
    term.options.theme = theme
    // Match the host's backing color to the theme so any gap exposed during a
    // resize (before xterm repaints) doesn't flash the old background.
    if (hostRef.current && theme.background) {
      hostRef.current.style.background = theme.background
    }
    try {
      fitRef.current?.fit()
    } catch {
      /* host may not be sized yet */
    }
    // A font change alters the column count at the same pixel size, so the
    // host element doesn't resize and the ResizeObserver never fires — the
    // pty must be told explicitly or wrapping desyncs until the next manual
    // resize. (No-op for inactive panes; they re-sync on activation.)
    resizeActiveRef.current()
  }, [
    settings.terminalFont,
    settings.terminalFontSize,
    settings.terminalScrollback,
    settings.terminalTheme,
  ])

  // Focus the input the moment the search bar opens.
  useEffect(() => {
    if (search.open) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [search.open])

  // Highlight matches as the query (or case sensitivity) changes. Incremental
  // keeps the active match under the cursor while typing instead of jumping.
  useEffect(() => {
    const addon = searchRef.current
    if (!addon || !search.open) return
    if (!search.term) {
      addon.clearDecorations()
      setSearch((s) => ({ ...s, index: 0, count: 0 }))
      return
    }
    addon.findNext(search.term, {
      incremental: true,
      caseSensitive: search.caseSensitive,
      decorations: searchDecorations(themeRef.current),
    })
  }, [search.open, search.term, search.caseSensitive])

  const findNext = () =>
    search.term &&
    searchRef.current?.findNext(search.term, {
      caseSensitive: search.caseSensitive,
      decorations: searchDecorations(themeRef.current),
    })
  const findPrevious = () =>
    search.term &&
    searchRef.current?.findPrevious(search.term, {
      caseSensitive: search.caseSensitive,
      decorations: searchDecorations(themeRef.current),
    })
  const closeSearch = () => {
    searchRef.current?.clearDecorations()
    setSearch((s) => ({ ...s, open: false }))
    termRef.current?.focus()
  }

  return (
    <div className="terminal-shell">
      <div ref={hostRef} className="terminal-host" />
      {search.open && (
        <div className="terminal-search" role="search">
          <input
            ref={searchInputRef}
            className="terminal-search-input"
            type="text"
            placeholder="Find"
            spellCheck={false}
            value={search.term}
            onChange={(e) =>
              setSearch((s) => ({ ...s, term: e.target.value }))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (e.shiftKey) findPrevious()
                else findNext()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                closeSearch()
              }
            }}
          />
          <span className="terminal-search-count">
            {search.term
              ? search.count
                ? `${search.index}/${search.count}`
                : 'No results'
              : ''}
          </span>
          <button
            className={`terminal-search-btn${
              search.caseSensitive ? ' active' : ''
            }`}
            title="Match case"
            onClick={() =>
              setSearch((s) => ({ ...s, caseSensitive: !s.caseSensitive }))
            }
          >
            Aa
          </button>
          <button
            className="terminal-search-btn"
            title="Previous match (Shift+Enter)"
            onClick={findPrevious}
          >
            ↑
          </button>
          <button
            className="terminal-search-btn"
            title="Next match (Enter)"
            onClick={findNext}
          >
            ↓
          </button>
          <button
            className="terminal-search-btn"
            title="Close (Esc)"
            onClick={closeSearch}
          >
            ✕
          </button>
        </div>
      )}
      {failure && (
        <div className="terminal-failure" role="alert">
          <div className="terminal-failure-text">
            <strong>
              Couldn’t {forkSession ? 'fork' : resumeSessionId ? 'resume' : 'start'}{' '}
              this {providerLabel(provider)} session
            </strong>
            <span>{failure}</span>
          </div>
          <div className="terminal-failure-actions">
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </button>
            <button type="button" onClick={() => onExitRef.current?.()}>
              Close
            </button>
          </div>
        </div>
      )}
      {starting && (
        <div className="terminal-loading" role="status" aria-live="polite">
          <div className="terminal-spinner-wrap" aria-hidden="true">
            <div className="terminal-spinner" />
            <span className="terminal-spinner-icon">
              <ProviderIcon provider={provider} size={20} />
            </span>
          </div>
          <div>
            {forkSession ? 'Forking' : resumeSessionId ? 'Resuming' : 'Starting'}{' '}
            {providerLabel(provider)} session…
          </div>
        </div>
      )}
    </div>
  )
}
