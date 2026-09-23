import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  LivePane,
  PaneActivityStatus,
  Provider,
  PtyActivity,
  Session,
  WorkspacePane,
} from '@shared/types'
import { api } from '../api'
import {
  livePaneMatchesSession,
  paneKeyFor,
  sessionKeyFor,
  type OpenPane,
} from '../util/paneKeys'
import { providerLabel } from '../components/ProviderIcon'

/**
 * Owns the open-pane set, the active pane, the live-pty registry, and the
 * back/forward history. Fully self-contained — its callbacks depend only on
 * its own state, so it can be lifted out of App without behavior change.
 */
export function usePanes() {
  const [openPanes, setOpenPanes] = useState<Map<string, OpenPane>>(new Map())
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [livePanes, setLivePanes] = useState<LivePane[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [historyIdx, setHistoryIdx] = useState(-1)
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false)

  const openPanesRef = useRef(openPanes)
  openPanesRef.current = openPanes
  const livePanesRef = useRef(livePanes)
  livePanesRef.current = livePanes
  const activeKeyRef = useRef(activeKey)
  activeKeyRef.current = activeKey
  const historyRef = useRef(history)
  historyRef.current = history
  const historyIdxRef = useRef(historyIdx)
  historyIdxRef.current = historyIdx
  const notifiedAttentionRef = useRef(new Set<string>())
  const lastNotificationAtRef = useRef(new Map<string, number>())
  // Per-pane snapshot of the session ids that already existed for a freshly
  // started pane's project+provider at spawn time. Reconciliation diffs the
  // current session list against this to learn the new session's real id.
  const baselineByPaneIdRef = useRef(new Map<string, Set<string>>())

  // A pty exiting drops its live-pane entry.
  useEffect(() => {
    return api.onPtyExit((e) => {
      baselineByPaneIdRef.current.delete(e.paneId)
      setLivePanes((prev) => prev.filter((p) => p.paneId !== e.paneId))
    })
  }, [])

  // Shell panes emit the command lines the user runs (via shell integration).
  // Resolve the pane's session id and let main auto-title it. Main keeps the
  // title locked once the user renames the session, so this is safe to fire on
  // every command.
  useEffect(() => {
    return api.onPtyCommand((e) => {
      const pane = livePanesRef.current.find((p) => p.paneId === e.paneId)
      if (!pane || pane.provider !== 'shell') return
      const sessionId = pane.resolvedSessionId ?? pane.sessionId
      if (!sessionId) return
      void api
        .autoTitleSession('shell', sessionId, e.command)
        .catch((err) => console.error('[session] auto-title failed:', err))
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    void api
      .getWorkspace()
      .then((panes) => {
        if (cancelled) return
        const next = new Map<string, OpenPane>()
        let nextActive: string | null = null
        for (const pane of panes) {
          const key = paneKeyFor(pane.provider, pane.projectPath, pane.sessionId)
          next.set(key, {
            key,
            provider: pane.provider,
            projectPath: pane.projectPath,
            resumeSessionId: pane.sessionId,
          })
          if (pane.active) nextActive = key
        }
        setOpenPanes(next)
        setActiveKey(nextActive ?? Array.from(next.keys())[0] ?? null)
        setHistory(Array.from(next.keys()))
        setHistoryIdx(next.size ? 0 : -1)
        setWorkspaceLoaded(true)
      })
      .catch((err) => {
        console.error('[workspace] restore failed:', err)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Stable fingerprint of pane-key → reconciled session id. A string (not a
  // Map) so the save effect below only re-runs when a resolution actually
  // changes, not on every livePanes activity churn. Pane keys can't contain
  // the NUL/newline separators.
  const resolvedPairs = livePanes
    .filter((p) => p.resolvedSessionId)
    .map((p) => `${p.openPaneKey}\u0000${p.resolvedSessionId}`)
    .sort()
    .join('\n')

  useEffect(() => {
    if (!workspaceLoaded) return
    const resolved = new Map(
      resolvedPairs
        ? resolvedPairs
            .split('\n')
            .map((pair) => pair.split('\u0000') as [string, string])
        : [],
    )
    const panes: WorkspacePane[] = Array.from(openPanes.values()).map((p) => ({
      provider: p.provider,
      projectPath: p.projectPath,
      // Prefer the reconciled on-disk id for panes that started as "new" —
      // without it, a restart restores them as fresh blank sessions instead
      // of resuming the conversation they became.
      // A fork restores as the copy it became, never by re-forking.
      sessionId: p.forkSession
        ? resolved.get(p.key)
        : (p.resumeSessionId ?? resolved.get(p.key)),
      active: p.key === activeKey,
    }))
    const timer = setTimeout(() => {
      void api
        .setWorkspace(panes)
        .catch((err) => console.error('[workspace] save failed:', err))
    }, 250)
    return () => clearTimeout(timer)
  }, [activeKey, openPanes, workspaceLoaded, resolvedPairs])

  const pushHistory = useCallback((key: string) => {
    const trimmed = historyRef.current.slice(0, historyIdxRef.current + 1)
    if (trimmed[trimmed.length - 1] === key) return
    const next = [...trimmed, key]
    historyRef.current = next
    historyIdxRef.current = next.length - 1
    setHistory(next)
    setHistoryIdx(next.length - 1)
  }, [])

  const focusPaneKey = useCallback(
    (key: string) => {
      if (!openPanesRef.current.has(key)) return
      setActiveKey(key)
      pushHistory(key)
    },
    [pushHistory],
  )

  const focusPaneAt = useCallback(
    (index: number) => {
      const key = Array.from(openPanesRef.current.keys())[index]
      if (key) focusPaneKey(key)
    },
    [focusPaneKey],
  )

  const focusAdjacentPane = useCallback(
    (direction: -1 | 1) => {
      const keys = Array.from(openPanesRef.current.keys())
      if (keys.length === 0) return
      const cur = activeKeyRef.current
      const idx = cur ? keys.indexOf(cur) : -1
      const nextIdx =
        idx < 0 ? 0 : (idx + direction + keys.length) % keys.length
      focusPaneKey(keys[nextIdx])
    },
    [focusPaneKey],
  )

  const handlePaneActivity = useCallback((evt: PtyActivity) => {
    const previous = livePanesRef.current.find((p) => p.paneId === evt.paneId)
    // Keep the previous array identity when nothing changed — activity events
    // fire constantly with multiple agents running, and a fresh array here
    // re-renders the entire app tree (sidebar included) every time.
    setLivePanes((prev) => {
      let changed = false
      const next = prev.map((p) => {
        if (p.paneId !== evt.paneId) return p
        const lastOutputAt = evt.lastOutputAt ?? p.lastOutputAt
        if (p.activity === evt.status && p.lastOutputAt === lastOutputAt)
          return p
        changed = true
        return { ...p, activity: evt.status, lastOutputAt }
      })
      return changed ? next : prev
    })
    if (!previous) return
    if (
      previous.activity === 'busy' &&
      evt.status === 'idle' &&
      previous.openPaneKey !== activeKeyRef.current &&
      !notifiedAttentionRef.current.has(evt.paneId)
    ) {
      const last = lastNotificationAtRef.current.get(evt.paneId) ?? 0
      if (Date.now() - last > 45_000) {
        notifiedAttentionRef.current.add(evt.paneId)
        lastNotificationAtRef.current.set(evt.paneId, Date.now())
        api.notifyPaneAttention(
          evt.paneId,
          `${providerLabel(previous.provider)} · ${previous.projectPath}`,
          'Session is quiet',
        )
      }
    }
    if (evt.status === 'busy') notifiedAttentionRef.current.delete(evt.paneId)
  }, [])

  useEffect(() => api.onPtyActivity(handlePaneActivity), [handlePaneActivity])

  // The Terminal reports when its agent stalls at a prompt waiting for the
  // user (detected by scanning the rendered screen). Stash it on the live pane
  // so the sidebar can show a "needs you" dot instead of the "working" one.
  const setPaneWaiting = useCallback((paneId: string, waiting: boolean) => {
    setLivePanes((prev) => {
      const cur = prev.find((p) => p.paneId === paneId)
      if (!cur || !!cur.waitingForInput === waiting) return prev
      return prev.map((p) =>
        p.paneId === paneId ? { ...p, waitingForInput: waiting } : p,
      )
    })
  }, [])

  useEffect(() => {
    return api.onPaneFocusRequested(({ paneId }) => {
      const pane = livePanesRef.current.find((p) => p.paneId === paneId)
      if (pane) focusPaneKey(pane.openPaneKey)
    })
  }, [focusPaneKey])

  /** Open or focus a pane for the given session. Re-clicking is a no-op spawn-wise. */
  const openPane = useCallback(
    (
      provider: Provider,
      projectPath: string,
      sessionId: string | undefined,
      uniqueSuffix?: string,
    ) => {
      // If this session is already running as a freshly-started pane (its id was
      // reconciled once the provider wrote it to disk), focus that live pane
      // rather than spawning a duplicate that resumes the conversation from
      // scratch — the running process stays exactly as it is.
      if (sessionId) {
        const live = livePanesRef.current.find(
          (p) =>
            livePaneMatchesSession(p, provider, projectPath, sessionId) &&
            openPanesRef.current.has(p.openPaneKey),
        )
        if (live) {
          focusPaneKey(live.openPaneKey)
          return
        }
      }
      const key = paneKeyFor(provider, projectPath, sessionId, uniqueSuffix)
      setOpenPanes((prev) => {
        if (prev.has(key)) return prev
        const next = new Map(prev)
        next.set(key, { key, provider, projectPath, resumeSessionId: sessionId })
        return next
      })
      setActiveKey(key)
      pushHistory(key)
    },
    [pushHistory, focusPaneKey],
  )

  /** Open a new Claude pane that forks `sessionId` (`--fork-session`). */
  const openForkPane = useCallback(
    (projectPath: string, sessionId: string) => {
      const key = paneKeyFor('claude', projectPath, undefined, `fork-${Date.now()}`)
      setOpenPanes((prev) => {
        const next = new Map(prev)
        next.set(key, {
          key,
          provider: 'claude',
          projectPath,
          resumeSessionId: sessionId,
          forkSession: true,
        })
        return next
      })
      setActiveKey(key)
      pushHistory(key)
    },
    [pushHistory],
  )

  const closePane = useCallback((key: string) => {
      setOpenPanes((prev) => {
        if (!prev.has(key)) return prev
        const next = new Map(prev)
        next.delete(key)
        return next
      })
      setActiveKey((cur) => {
        if (cur !== key) return cur
        // Choose another open pane to focus, prefer the previous one in history.
        for (let i = historyIdxRef.current - 1; i >= 0; i--) {
          const candidate = historyRef.current[i]
          if (
            candidate &&
            candidate !== key &&
            openPanesRef.current.has(candidate)
          )
            return candidate
        }
        const remaining = Array.from(openPanesRef.current.keys()).filter(
          (k) => k !== key,
        )
        return remaining[remaining.length - 1] ?? null
      })
      setLivePanes((prev) => prev.filter((p) => p.openPaneKey !== key))
  }, [])

  const closeActive = useCallback(() => {
    if (activeKey) closePane(activeKey)
  }, [activeKey, closePane])

  const closeInactivePanes = useCallback(() => {
    const keep = activeKeyRef.current
    const keysToClose = new Set(
      Array.from(openPanesRef.current.keys()).filter((key) => key !== keep),
    )
    if (keysToClose.size === 0) return

    setOpenPanes((prev) => {
      const next = new Map(prev)
      for (const key of keysToClose) next.delete(key)
      return next
    })
    setLivePanes((prev) =>
      prev.filter((pane) => !keysToClose.has(pane.openPaneKey)),
    )
    // Side effects must stay out of updater functions (StrictMode re-invokes
    // them); historyRef mirrors the state, so compute from it directly.
    const next = historyRef.current.filter((key) => !keysToClose.has(key))
    historyRef.current = next
    historyIdxRef.current = Math.max(0, next.findIndex((key) => key === keep))
    setHistory(next)
    setHistoryIdx(next.length ? historyIdxRef.current : -1)
  }, [])

  const goBack = useCallback(() => {
    let target = historyIdxRef.current - 1
    while (target >= 0) {
      const key = historyRef.current[target]
      if (key && openPanesRef.current.has(key)) {
        historyIdxRef.current = target
        setHistoryIdx(target)
        setActiveKey(key)
        return
      }
      target--
    }
  }, [])

  const goForward = useCallback(() => {
    let target = historyIdxRef.current + 1
    while (target < historyRef.current.length) {
      const key = historyRef.current[target]
      if (key && openPanesRef.current.has(key)) {
        historyIdxRef.current = target
        setHistoryIdx(target)
        setActiveKey(key)
        return
      }
      target++
    }
  }, [])

  const onPaneStarted = useCallback(
    (
      paneId: string,
      openPaneKey: string,
      provider: Provider,
      projectPath: string,
      sessionId: string | undefined,
      /** Session ids that already existed for this project+provider when the
       *  pane spawned. Pass undefined (not an empty array) when the project's
       *  sessions aren't loaded yet, so reconciliation skips this pane rather
       *  than mislinking it to a pre-existing session. */
      baselineSessionIds?: string[],
    ) => {
      if (!sessionId && baselineSessionIds)
        baselineByPaneIdRef.current.set(paneId, new Set(baselineSessionIds))
      setLivePanes((prev) =>
        prev.some((p) => p.paneId === paneId)
          ? prev
          : [
              ...prev,
              {
                openPaneKey,
                paneId,
                provider,
                projectPath,
                sessionId,
                startedAt: Date.now(),
                activity: 'starting' as PaneActivityStatus,
              },
            ],
      )
    },
    [],
  )

  /**
   * Learn the real session id of freshly-started panes by diffing the current
   * session list against each pane's spawn-time baseline: a session that's
   * appeared since (and isn't already owned by another pane) is this pane's.
   * Only links when exactly one candidate exists, so concurrent new sessions
   * in the same project stay unlinked rather than risk a wrong match. Called
   * whenever the session list refreshes.
   */
  const reconcileSessions = useCallback(
    (sessionsByProject: Record<string, Session[]>) => {
      setLivePanes((prev) => {
        let changed = false
        const next = prev.map((p) => {
          if (p.sessionId || p.resolvedSessionId) return p
          const baseline = baselineByPaneIdRef.current.get(p.paneId)
          if (!baseline) return p
          const claimed = new Set<string>()
          for (const lp of prev) {
            if (lp.paneId === p.paneId) continue
            if (lp.sessionId)
              claimed.add(
                sessionKeyFor(lp.provider, lp.projectPath, lp.sessionId),
              )
            if (lp.resolvedSessionId)
              claimed.add(
                sessionKeyFor(lp.provider, lp.projectPath, lp.resolvedSessionId),
              )
          }
          for (const op of openPanesRef.current.values())
            if (op.resumeSessionId)
              claimed.add(
                sessionKeyFor(op.provider, op.projectPath, op.resumeSessionId),
              )
          const candidates = (sessionsByProject[p.projectPath] ?? [])
            .filter(
              (s) =>
                s.provider === p.provider &&
                !baseline.has(s.id) &&
                !claimed.has(sessionKeyFor(s.provider, p.projectPath, s.id)),
            )
            .map((s) => s.id)
          if (candidates.length !== 1) return p
          changed = true
          return { ...p, resolvedSessionId: candidates[0] }
        })
        return changed ? next : prev
      })
    },
    [],
  )

  const onSelectLivePane = useCallback(
    (paneId: string) => {
      const lp = livePanes.find((p) => p.paneId === paneId)
      if (!lp) return
      if (!openPanes.has(lp.openPaneKey)) return
      focusPaneKey(lp.openPaneKey)
    },
    [livePanes, openPanes, focusPaneKey],
  )

  const canGoBack = historyIdx > 0
  const canGoForward = historyIdx >= 0 && historyIdx < history.length - 1

  return {
    openPanes,
    activeKey,
    livePanes,
    openPane,
    openForkPane,
    closePane,
    closeActive,
    closeInactivePanes,
    focusPaneKey,
    focusPaneAt,
    focusAdjacentPane,
    goBack,
    goForward,
    onPaneStarted,
    onSelectLivePane,
    reconcileSessions,
    setPaneWaiting,
    canGoBack,
    canGoForward,
  }
}
