import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Project, ProviderDefinition, Session, Settings } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'
import { api } from '../api'
import { setProviderDefinitions } from '../components/ProviderIcon'

function sameSessionList(a: Session[] | undefined, b: Session[]): boolean {
  if (!a || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const left = a[i]
    const right = b[i]
    if (
      left.id !== right.id ||
      left.provider !== right.provider ||
      left.projectId !== right.projectId ||
      left.title !== right.title ||
      left.preview !== right.preview ||
      left.archived !== right.archived ||
      left.createdAt !== right.createdAt ||
      left.updatedAt !== right.updatedAt ||
      left.readAt !== right.readAt ||
      left.pinned !== right.pinned ||
      left.trashedAt !== right.trashedAt
    ) {
      return false
    }
  }
  return true
}

/**
 * Owns project/session/settings data and keeps it in sync with the filesystem
 * via the change feed. Also resolves provider-CLI availability once on mount
 * and applies the accent color. Sidebar width is intentionally NOT applied here
 * (useSidebarLayout owns that, fed `settings.sidebarWidth`).
 */
export function useAppData() {
  const [projects, setProjects] = useState<Project[]>([])
  const [sessionsByProject, setSessionsByProject] = useState<
    Record<string, Session[]>
  >({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [expandedSessions, setExpandedSessions] = useState<Set<string>>(
    new Set(),
  )
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [showArchivedProjects, setShowArchivedProjects] = useState(false)
  const [showArchivedSessions, setShowArchivedSessions] = useState(false)
  const [providerAvail, setProviderAvail] = useState<Record<string, boolean> | null>(
    null,
  )
  const [providerDefs, setProviderDefs] = useState<ProviderDefinition[]>([])

  // Startup-load tracking for the sidebar loading indicator. The initial load
  // spans three async steps — the project list, pinned-session discovery, and
  // the first session-list fetch for every persisted-expanded project. We latch
  // `initialLoadDone` true once all three settle so later lazy loads (expanding
  // a project by hand) never re-trigger the global spinner.
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const [pinnedDiscovered, setPinnedDiscovered] = useState(false)
  const [expandedSeeded, setExpandedSeeded] = useState(false)
  const [initialLoadDone, setInitialLoadDone] = useState(false)

  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const sessionRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )

  // Seed the expanded set from persisted per-project state, once, when
  // projects first load. Later refreshes must not stomp in-session toggles.
  const seededExpandedRef = useRef(false)
  useEffect(() => {
    if (seededExpandedRef.current || projects.length === 0) return
    seededExpandedRef.current = true
    setExpanded(new Set(projects.filter((p) => p.expanded).map((p) => p.id)))
    setExpandedSeeded(true)
  }, [projects])

  const refreshProjects = useCallback(async () => {
    try {
      setProjects(await api.listProjects())
    } catch (err) {
      console.error('[data] refreshProjects failed:', err)
    } finally {
      setProjectsLoaded(true)
    }
  }, [])

  const refreshSessions = useCallback(async (projectId: string) => {
    try {
      const list = await api.listSessions(projectId)
      setSessionsByProject((prev) =>
        sameSessionList(prev[projectId], list) ? prev : { ...prev, [projectId]: list },
      )
    } catch (err) {
      console.error('[data] refreshSessions failed:', err)
    }
  }, [])

  // Projects contributing pinned sessions must refresh too, even while
  // collapsed — the Pinned section's title/preview/unread state is derived
  // from their session lists.
  const pinnedProjectIdsRef = useRef<Set<string>>(new Set())

  const refreshExpandedSessionsSoon = useCallback(() => {
    if (sessionRefreshTimerRef.current) return
    sessionRefreshTimerRef.current = setTimeout(() => {
      sessionRefreshTimerRef.current = null
      const targets = new Set([
        ...expandedRef.current,
        ...pinnedProjectIdsRef.current,
      ])
      for (const pid of targets) void refreshSessions(pid)
    }, 150)
  }, [refreshSessions])

  useEffect(() => {
    for (const projectId of expanded) {
      if (!sessionsByProject[projectId]) void refreshSessions(projectId)
    }
  }, [expanded, refreshSessions, sessionsByProject])

  // Pinned sessions can live in any project, including collapsed ones whose
  // sessions are never lazily loaded. On mount, ask the main process which
  // projects hold pins and load their full session lists, so the derived
  // `pinnedSessions` below is complete regardless of what's expanded.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const pinned = await api.listPinnedSessions()
        if (cancelled) return
        await Promise.all(
          Array.from(new Set(pinned.map((s) => s.projectId))).map((projectId) =>
            refreshSessions(projectId),
          ),
        )
      } catch (err) {
        console.error('[data] discover pinned sessions failed:', err)
      } finally {
        if (!cancelled) setPinnedDiscovered(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refreshSessions])

  // Are any persisted-expanded projects still waiting on their first session
  // fetch? (Newly-expanded projects after startup also show here, but the latch
  // below has already fired by then, so they don't reopen the global spinner.)
  const initialSessionsPending = useMemo(
    () => projects.some((p) => expanded.has(p.id) && !sessionsByProject[p.id]),
    [projects, expanded, sessionsByProject],
  )

  // Latch the startup load off once the project list is in, pins are
  // discovered, the expanded set has been seeded, and no expanded project is
  // still fetching its sessions. `projects.length === 0` covers fresh installs
  // where seeding never runs.
  useEffect(() => {
    if (initialLoadDone) return
    if (
      projectsLoaded &&
      pinnedDiscovered &&
      (expandedSeeded || projects.length === 0) &&
      !initialSessionsPending
    ) {
      setInitialLoadDone(true)
    }
  }, [
    initialLoadDone,
    projectsLoaded,
    pinnedDiscovered,
    expandedSeeded,
    projects.length,
    initialSessionsPending,
  ])

  // Safety net: never let the loading indicator stick if a step stalls (e.g. a
  // slow disk or a failed session read that leaves a project's entry unset).
  useEffect(() => {
    const t = setTimeout(() => setInitialLoadDone(true), 8000)
    return () => clearTimeout(t)
  }, [])

  // Single source of truth: derive the flat pinned list from the loaded
  // sessions so unread/running/rename state stays automatically consistent.
  // Pinning always wins over archive-hiding — a pin is an explicit "keep this
  // visible" signal, and the session is gone from its project tree either way.
  const pinnedSessions = useMemo(
    () =>
      Object.values(sessionsByProject)
        .flat()
        .filter((s) => s.pinned)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sessionsByProject],
  )
  useEffect(() => {
    pinnedProjectIdsRef.current = new Set(
      pinnedSessions.map((s) => s.projectId),
    )
  }, [pinnedSessions])

  /**
   * Mark a session read (clears the unread dot) or unread. Optimistically
   * patches local `readAt` for an instant dot change, then persists.
   */
  const markSessionRead = useCallback(
    (projectId: string, provider: string, sessionId: string, read = true) => {
      setSessionsByProject((prev) => {
        const list = prev[projectId]
        if (!list) return prev
        let changed = false
        const next = list.map((s) => {
          if (s.provider === provider && s.id === sessionId) {
            changed = true
            return { ...s, readAt: read ? Date.now() : 0 }
          }
          return s
        })
        return changed ? { ...prev, [projectId]: next } : prev
      })
      void api
        .setSessionRead(provider, sessionId, read)
        .catch((err) => console.error('[data] setSessionRead failed:', err))
    },
    [],
  )

  /**
   * Pin or unpin a session. Optimistically flips `pinned` in local state so
   * the Pinned section updates instantly, then persists.
   */
  const setSessionPinned = useCallback(
    (projectId: string, provider: string, sessionId: string, pinned: boolean) => {
      setSessionsByProject((prev) => {
        const list = prev[projectId]
        if (!list) return prev
        let changed = false
        const next = list.map((s) => {
          if (s.provider === provider && s.id === sessionId) {
            changed = true
            return { ...s, pinned }
          }
          return s
        })
        return changed ? { ...prev, [projectId]: next } : prev
      })
      void api
        .setSessionPinned(provider, sessionId, pinned)
        .catch((err) => console.error('[data] setSessionPinned failed:', err))
    },
    [],
  )

  // Only sync the transient sidebar toggle when the PERSISTED value actually
  // changes — refreshSettings runs on every settings broadcast (zoom, accent,
  // a keystroke in a provider field…), and unconditionally re-seeding would
  // silently revert an in-session toggle.
  const lastPersistedShowArchivedRef = useRef<boolean | null>(null)
  const refreshSettings = useCallback(async () => {
    try {
      const s = await api.getSettings()
      setSettings(s)
      if (lastPersistedShowArchivedRef.current !== s.showArchivedSessions) {
        lastPersistedShowArchivedRef.current = s.showArchivedSessions
        setShowArchivedSessions(s.showArchivedSessions)
      }
    } catch (err) {
      console.error('[data] refreshSettings failed:', err)
    }
  }, [])

  const refreshProviders = useCallback(async () => {
    try {
      const defs = await api.listProviders()
      setProviderDefinitions(defs)
      setProviderDefs(defs)
      setProviderAvail(await api.getProviderAvailability())
    } catch (err) {
      console.error('[data] refreshProviders failed:', err)
    }
  }, [])

  useEffect(() => {
    void refreshProjects()
    void refreshSettings()
    void refreshProviders()
  }, [refreshProjects, refreshProviders, refreshSettings])

  useEffect(() => {
    const off = api.onChange((evt) => {
      if (evt.kind === 'projects') void refreshProjects()
      else if (evt.kind === 'sessions') {
        refreshExpandedSessionsSoon()
      } else if (evt.kind === 'settings') {
        void refreshSettings()
        void refreshProviders()
      }
    })
    return () => {
      off()
      if (sessionRefreshTimerRef.current) {
        clearTimeout(sessionRefreshTimerRef.current)
        sessionRefreshTimerRef.current = null
      }
    }
  }, [
    refreshExpandedSessionsSoon,
    refreshProjects,
    refreshProviders,
    refreshSettings,
  ])

  // Apply accent color.
  useEffect(() => {
    const accentMap: Record<Settings['accentColor'], string> = {
      coral: '#ff8989',
      amber: '#f6c177',
      orange: '#f08c54',
      violet: '#c397d8',
      teal: '#79c8c8',
      rose: '#e96aa4',
    }
    document.documentElement.style.setProperty(
      '--accent',
      accentMap[settings.accentColor],
    )
  }, [settings.accentColor])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty(
      '--glass-sidebar-tint-opacity',
      String(settings.sidebarTintOpacity ?? DEFAULT_SETTINGS.sidebarTintOpacity),
    )
  }, [settings.sidebarTintOpacity])

  return {
    initialLoading: !initialLoadDone,
    projects,
    setProjects,
    sessionsByProject,
    expanded,
    setExpanded,
    expandedSessions,
    setExpandedSessions,
    settings,
    showArchivedProjects,
    setShowArchivedProjects,
    showArchivedSessions,
    setShowArchivedSessions,
    providerAvail,
    providerDefs,
    refreshProjects,
    refreshSessions,
    refreshSettings,
    markSessionRead,
    pinnedSessions,
    setSessionPinned,
  }
}
