import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LivePane, Project, Provider, Session } from '@shared/types'
import { api } from './api'
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu'
import { ExplorerPanel } from './components/ExplorerPanel'
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon } from './components/Icons'
import { NewSessionMenu } from './components/NewSessionMenu'
import { PromptDialog, type PromptRequest } from './components/PromptDialog'
import { ProviderIcon, providerLabel } from './components/ProviderIcon'
import { SchedulesPanel } from './components/SchedulesPanel'
import { SearchPalette } from './components/SearchPalette'
import { SettingsPanel } from './components/SettingsPanel'
import { Sidebar } from './components/Sidebar'
import { Terminal } from './components/Terminal'
import { useAppData } from './hooks/useAppData'
import { useExplorerLayout } from './hooks/useExplorerLayout'
import { usePanes } from './hooks/usePanes'
import { useSidebarLayout } from './hooks/useSidebarLayout'
import { rangeKeys } from './util/selection'
import {
  paneKeyFor,
  sessionKeyFor,
  type OpenPane,
  type SessionRef,
} from './util/paneKeys'
import shellsightLogo from './assets/shellsight.png'

interface CtxMenuState {
  x: number
  y: number
  items: ContextMenuItem[]
}

interface NewSessionState {
  x: number
  y: number
  projectPath?: string
}

export function App() {
  const {
    initialLoading,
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
    markSessionRead,
    pinnedSessions,
    setSessionPinned,
  } = useAppData()

  const {
    openPanes,
    activeKey,
    livePanes,
    openPane,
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
  } = usePanes()

  const { sidebarCollapsed, setSidebarCollapsed, sidebarWidth, onResizeStart } =
    useSidebarLayout(settings.sidebarWidth, settings.sidebarCollapsed)
  const {
    explorerVisible,
    explorerWidth,
    toggleExplorer,
    showExplorer,
    onExplorerResizeStart,
  } = useExplorerLayout(settings.explorerVisible, settings.explorerWidth)
  // Folder explicitly chosen by clicking a project in the sidebar. Takes
  // precedence over the active pane's project for the explorer panel, and is
  // cleared whenever the active pane changes so the explorer resumes following
  // the focused terminal.
  const [explorerProjectId, setExplorerProjectId] = useState<string | null>(
    null,
  )
  // Multi-select — only one of projects/sessions populated at a time.
  const [selectedProjects, setSelectedProjects] = useState<Set<string>>(
    new Set(),
  )
  const [selectedSessions, setSelectedSessions] = useState<
    Map<string, SessionRef>
  >(new Map())
  const [sessionAnchor, setSessionAnchor] = useState<{
    projectId: string
    key: string
  } | null>(null)

  // Overlays
  const [searchOpen, setSearchOpen] = useState(false)
  const [panePaletteOpen, setPanePaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [schedulesOpen, setSchedulesOpen] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null)
  const [promptReq, setPromptReq] = useState<PromptRequest | null>(null)
  const [newSessionMenu, setNewSessionMenu] = useState<NewSessionState | null>(
    null,
  )
  const [updateReady, setUpdateReady] = useState<string | null>(null)
  const overlayOpen =
    searchOpen ||
    panePaletteOpen ||
    settingsOpen ||
    schedulesOpen ||
    Boolean(ctxMenu) ||
    Boolean(promptReq) ||
    Boolean(newSessionMenu)

  useEffect(() => {
    return api.onUpdateDownloaded(({ version }) => setUpdateReady(version))
  }, [])

  // Mark sessions read as you view them: the one you switch to, and the one you
  // just left (you were looking at it, so any output while active counts as
  // seen). Read via a ref so the effect only fires on active-pane changes.
  const openPanesRef = useRef(openPanes)
  openPanesRef.current = openPanes
  const livePanesRef = useRef(livePanes)
  livePanesRef.current = livePanes
  const prevActiveKeyRef = useRef<string | null>(null)
  const manuallyUnreadSessionKeysRef = useRef<Set<string>>(new Set())
  const activeSessionIdForRead = useMemo(() => {
    const pane = activeKey ? openPanes.get(activeKey) : undefined
    if (!pane) return undefined
    return (
      pane.resumeSessionId ??
      livePanes.find((p) => p.openPaneKey === pane.key)?.resolvedSessionId
    )
  }, [activeKey, openPanes, livePanes])
  useEffect(() => {
    const markByKey = (key: string | null) => {
      const pane = key ? openPanesRef.current.get(key) : undefined
      if (!pane) return
      const sessionId =
        pane.resumeSessionId ??
        livePanesRef.current.find((p) => p.openPaneKey === pane.key)
          ?.resolvedSessionId
      if (!sessionId) return
      const sessionKey = sessionKeyFor(pane.provider, pane.projectPath, sessionId)
      if (manuallyUnreadSessionKeysRef.current.has(sessionKey)) return
      markSessionRead(pane.projectPath, pane.provider, sessionId)
    }
    const prev = prevActiveKeyRef.current
    if (prev && prev !== activeKey) markByKey(prev)
    markByKey(activeKey)
    prevActiveKeyRef.current = activeKey
  }, [activeKey, activeSessionIdForRead, markSessionRead])

  // Reconcile freshly-started panes with the real session ids their providers
  // write to disk, so re-selecting one in the sidebar focuses the running pane
  // instead of spawning a duplicate that resumes from scratch.
  useEffect(() => {
    reconcileSessions(sessionsByProject)
  }, [sessionsByProject, reconcileSessions])

  // ---- Global shortcuts ------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // With an overlay (settings, palettes, dialogs) open, pane-level
      // shortcuts must not act on the UI hidden behind it — ⌘W would silently
      // close a terminal pane while the user is typing in a dialog. Palette
      // toggles stay live so re-pressing them closes the palette.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        setPanePaletteOpen(true)
      }
      if (e.key === 'Escape') {
        if (overlayOpen) return
        setSelectedProjects((prev) => (prev.size ? new Set() : prev))
        setSelectedSessions((prev) => (prev.size ? new Map() : prev))
      }
      if (overlayOpen) return
      if ((e.metaKey || e.ctrlKey) && e.key === '[') {
        e.preventDefault()
        focusAdjacentPane(-1)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ']') {
        e.preventDefault()
        focusAdjacentPane(1)
      }
      if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        e.preventDefault()
        focusPaneAt(Number(e.key) - 1)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault()
        setSidebarCollapsed((v) => !v)
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        closeActive()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusAdjacentPane, focusPaneAt, overlayOpen, setSidebarCollapsed, closeActive])

  const clearSelections = useCallback(() => {
    setSelectedProjects(new Set())
    setSelectedSessions(new Map())
  }, [])

  // Stable identities for Sidebar props so React.memo(Sidebar) can skip
  // re-renders during livePanes/session churn.
  const selectedSessionKeys = useMemo(
    () => new Set(selectedSessions.keys()),
    [selectedSessions],
  )
  const onToggleExpandedSessions = useCallback(
    (id: string) => {
      setExpandedSessions((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    },
    [setExpandedSessions],
  )
  const onOpenSearch = useCallback(() => setSearchOpen(true), [])
  const onOpenSettings = useCallback(() => setSettingsOpen(true), [])
  const onOpenSchedules = useCallback(() => setSchedulesOpen(true), [])
  const onOpenNewSessionMenu = useCallback(
    (e: { clientX: number; clientY: number }) =>
      setNewSessionMenu({ x: e.clientX, y: e.clientY }),
    [],
  )

  /** Compute the visible session key order for a project (matches sidebar order). */
  const orderedSessionKeysFor = useCallback(
    (projectId: string): { keys: string[]; refs: SessionRef[] } => {
      const all = sessionsByProject[projectId] ?? []
      // Pinned sessions render in the separate Pinned section, not in the
      // project tree — including them here lets a shift-click range silently
      // select (and bulk-junk) sessions that aren't even visible in the list.
      const filtered = (
        showArchivedSessions ? all : all.filter((s) => !s.archived)
      ).filter((s) => !s.pinned)
      const sorted = [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)
      return {
        keys: sorted.map((s) => sessionKeyFor(s.provider, projectId, s.id)),
        refs: sorted.map((s) => ({
          provider: s.provider,
          projectId,
          sessionId: s.id,
          archived: s.archived,
        })),
      }
    },
    [sessionsByProject, showArchivedSessions],
  )

  // ---- Sidebar interactions --------------------------------------------

  const toggleProject = useCallback(
    (id: string) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else {
          next.add(id)
          void refreshSessions(id)
        }
        void api
          .setProjectExpanded(id, next.has(id))
          .catch((err) => console.error('[project] save expanded failed:', err))
        return next
      })
    },
    [refreshSessions, setExpanded],
  )

  const onSelectSession = useCallback(
    (
      projectId: string,
      provider: Provider,
      sessionId: string,
      e?: React.MouseEvent,
    ) => {
      const session = (sessionsByProject[projectId] ?? []).find(
        (s) => s.provider === provider && s.id === sessionId,
      )
      if (!session) return
      const key = sessionKeyFor(provider, projectId, sessionId)

      // Shift-click: range-extend within the same project from the anchor.
      if (
        e?.shiftKey &&
        sessionAnchor &&
        sessionAnchor.projectId === projectId
      ) {
        const { keys, refs } = orderedSessionKeysFor(projectId)
        const refByKey = new Map(keys.map((k, i) => [k, refs[i]]))
        const inRange = rangeKeys(keys, sessionAnchor.key, key)
        if (inRange.length > 0) {
          setSelectedSessions((prev) => {
            const next = new Map(prev)
            for (const k of inRange) {
              const ref = refByKey.get(k)
              if (ref) next.set(k, ref)
            }
            return next
          })
          setSelectedProjects(new Set())
        }
        return
      }

      // Cmd/Ctrl-click: toggle this session in selection.
      if (e && (e.metaKey || e.ctrlKey)) {
        setSelectedSessions((prev) => {
          const next = new Map(prev)
          if (next.has(key)) next.delete(key)
          else
            next.set(key, {
              provider: session.provider,
              projectId,
              sessionId,
              archived: session.archived,
            })
          return next
        })
        setSelectedProjects(new Set())
        setSessionAnchor({ projectId, key })
        return
      }

      // Plain click: clear any existing selection, then open.
      clearSelections()
      setSessionAnchor({ projectId, key })
      manuallyUnreadSessionKeysRef.current.delete(key)
      markSessionRead(projectId, provider, sessionId)
      openPane(provider, projectId, sessionId)
    },
    [
      openPane,
      sessionsByProject,
      sessionAnchor,
      orderedSessionKeysFor,
      clearSelections,
      markSessionRead,
    ],
  )

  /** Cmd/Ctrl-click on a project = multi-select toggle; plain click = expand/collapse. */
  const onProjectClick = useCallback(
    (project: Project, e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey) {
        setSelectedProjects((prev) => {
          const next = new Set(prev)
          if (next.has(project.id)) next.delete(project.id)
          else next.add(project.id)
          return next
        })
        setSelectedSessions(new Map())
        return
      }
      clearSelections()
      toggleProject(project.id)
      // Surface the in-app file explorer for the clicked folder.
      setExplorerProjectId(project.id)
      showExplorer()
    },
    [toggleProject, clearSelections, showExplorer],
  )

  // Once the user focuses a different terminal pane, let the explorer follow it
  // again instead of staying pinned to the last clicked project.
  useEffect(() => {
    setExplorerProjectId(null)
  }, [activeKey])

  const onNewSessionInProject = useCallback(
    (projectId: string, e: React.MouseEvent) => {
      setNewSessionMenu({ x: e.clientX, y: e.clientY, projectPath: projectId })
    },
    [],
  )

  const onPickNewProvider = useCallback(
    async (provider: Provider) => {
      try {
        let projectPath = newSessionMenu?.projectPath
        if (!projectPath) {
          projectPath = (await api.pickFolder()) ?? undefined
          if (!projectPath) return
          await api.addProject(projectPath)
          await refreshProjects()
        }
        // Each "new" click gets a unique key so multiple new sessions can coexist.
        const suffix = `${Date.now()}`
        if (provider === 'shell') {
          const session = await api.createShellSession(projectPath)
          await refreshSessions(projectPath)
          openPane(provider, projectPath, session.id)
        } else {
          openPane(provider, projectPath, undefined, suffix)
        }
      } catch (err) {
        console.error('[session] create failed:', err)
      }
    },
    [newSessionMenu, openPane, refreshProjects, refreshSessions],
  )

  const sidebarProjects = useMemo(() => {
    const days = settings.hideInactiveAfterDays
    if (!days) return projects
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
    return projects.filter((project) => project.lastActivity >= cutoff)
  }, [projects, settings.hideInactiveAfterDays])

  // Full project id → name map (not sidebarProjects) so the Pinned section can
  // label a pin even when its project is filtered out by the inactivity setting.
  const projectNames = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p.name])),
    [projects],
  )

  const onAddProject = useCallback(async () => {
    try {
      const path = await api.pickFolder()
      if (!path) return
      await api.addProject(path)
      await refreshProjects()
      setExpanded((prev) => {
        const next = new Set(prev)
        next.add(path)
        return next
      })
      void api
        .setProjectExpanded(path, true)
        .catch((err) => console.error('[project] save expanded failed:', err))
    } catch (err) {
      console.error('[project] add failed:', err)
    }
  }, [refreshProjects, setExpanded])

  // ---- Bulk actions ----------------------------------------------------

  const bulkArchiveSessions = useCallback(
    async (archive: boolean) => {
      const refs = Array.from(selectedSessions.values())
      if (refs.length === 0) return
      await api.bulkSetSessionArchived(refs, archive)
      const pids = new Set(refs.map((r) => r.projectId))
      await Promise.all(Array.from(pids, (pid) => refreshSessions(pid)))
      clearSelections()
    },
    [selectedSessions, refreshSessions, clearSelections],
  )

  const bulkDeleteSessions = useCallback(async () => {
    const refs = Array.from(selectedSessions.values())
    const canDelete = new Map(providerDefs.map((p) => [p.id, p.canDeleteSessions]))
    const deletable = refs.filter((r) => canDelete.get(r.provider))
    const skippedCount = refs.length - deletable.length
    if (deletable.length === 0) return
    if (settings.confirmSessionDelete) {
      const msg =
        skippedCount > 0
          ? `Move ${deletable.length} session(s) to Junk?\n\n` +
            `${skippedCount} non-deletable session(s) will be skipped.`
          : `Move ${deletable.length} session(s) to Junk?`
      if (
        !(await api.confirm({
          message: msg,
          detail: 'Junk sessions can be restored from Settings for 30 days.',
          confirmLabel: 'OK',
          destructive: true,
        }))
      )
        return
    }
    await api.bulkDeleteSessions(deletable)
    for (const r of deletable) {
      closePane(paneKeyFor(r.provider, r.projectId, r.sessionId))
    }
    const pids = new Set(deletable.map((r) => r.projectId))
    await Promise.all(Array.from(pids, (pid) => refreshSessions(pid)))
    await refreshProjects()
    clearSelections()
  }, [
    selectedSessions,
    providerDefs,
    settings.confirmSessionDelete,
    refreshSessions,
    refreshProjects,
    clearSelections,
    closePane,
  ])

  // Move a single session to Junk — used by the sidebar's keyboard Delete on the
  // focused row (the context menu's "Move to Junk" runs the same steps inline).
  const moveSessionToJunk = useCallback(
    async (session: Session) => {
      const canDeleteSession =
        providerDefs.find((p) => p.id === session.provider)?.canDeleteSessions ??
        false
      if (!canDeleteSession) return
      if (
        settings.confirmSessionDelete &&
        !(await api.confirm({
          message: `Move "${session.title}" to Junk?`,
          detail: 'This session can be restored from Settings for 30 days.',
          confirmLabel: 'OK',
          destructive: true,
        }))
      ) {
        return
      }
      await api.deleteSession(session.provider, session.id)
      await refreshSessions(session.projectId)
      await refreshProjects()
      closePane(paneKeyFor(session.provider, session.projectId, session.id))
    },
    [
      providerDefs,
      settings.confirmSessionDelete,
      refreshSessions,
      refreshProjects,
      closePane,
    ],
  )

  const bulkArchiveProjects = useCallback(
    async (archive: boolean) => {
      for (const id of selectedProjects)
        await api.setProjectArchived(id, archive)
      await refreshProjects()
      clearSelections()
    },
    [selectedProjects, refreshProjects, clearSelections],
  )

  const onProjectContext = useCallback(
    (project: Project, e: React.MouseEvent) => {
      e.preventDefault()
      const projectInSel =
        selectedProjects.size > 0 && selectedProjects.has(project.id)
      if (projectInSel && selectedProjects.size > 1) {
        const n = selectedProjects.size
        const allArchived = Array.from(selectedProjects).every(
          (id) => projects.find((p) => p.id === id)?.archived,
        )
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          items: [
            {
              label: allArchived
                ? `Unarchive ${n} projects`
                : `Archive ${n} projects`,
              onSelect: () => void bulkArchiveProjects(!allArchived),
            },
            {
              label: 'Clear selection',
              onSelect: () => setSelectedProjects(new Set()),
            },
          ],
        })
        return
      }
      const items: ContextMenuItem[] = [
        {
          label: project.archived ? 'Unarchive project' : 'Archive project',
          onSelect: async () => {
            await api.setProjectArchived(project.id, !project.archived)
            await refreshProjects()
          },
        },
        {
          label: 'Rename project',
          onSelect: () => {
            setPromptReq({
              title: 'Rename project',
              initialValue: project.name,
              placeholder: 'Project name',
              onSubmit: (next) => {
                void (async () => {
                  await api.setProjectName(project.id, next)
                  await refreshProjects()
                })()
              },
            })
          },
        },
        {
          label: 'Reveal in Finder',
          onSelect: () => void api.revealInFinder(project.path),
        },
      ]
      setCtxMenu({ x: e.clientX, y: e.clientY, items })
    },
    [refreshProjects, selectedProjects, projects, bulkArchiveProjects],
  )

  const onSessionContext = useCallback(
    (session: Session, e: React.MouseEvent) => {
      e.preventDefault()
      const key = sessionKeyFor(
        session.provider,
        session.projectId,
        session.id,
      )
      const inSel = selectedSessions.has(key)
      if (inSel && selectedSessions.size > 1) {
        const refs = Array.from(selectedSessions.values())
        const allArchived = refs.every((r) => r.archived)
        const n = refs.length
        const canDelete = new Map(providerDefs.map((p) => [p.id, p.canDeleteSessions]))
        const deletableCount = refs.filter((r) => canDelete.get(r.provider)).length
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          items: [
            {
              label: allArchived
                ? `Unarchive ${n} sessions`
                : `Archive ${n} sessions`,
              onSelect: () => void bulkArchiveSessions(!allArchived),
            },
            {
              label: `Move ${deletableCount} session${
                deletableCount === 1 ? '' : 's'
              } to Junk${
                deletableCount < n
                  ? ` (${n - deletableCount} skipped)`
                  : ''
              }`,
              danger: true,
              disabled: deletableCount === 0,
              onSelect: () => void bulkDeleteSessions(),
            },
            {
              label: 'Clear selection',
              onSelect: () => setSelectedSessions(new Map()),
            },
          ],
        })
        return
      }
      const unread = session.updatedAt > (session.readAt ?? 0)
      const readItem: ContextMenuItem = {
        label: unread ? 'Mark as read' : 'Mark as unread',
        onSelect: () => {
          const key = sessionKeyFor(
            session.provider,
            session.projectId,
            session.id,
          )
          if (unread) manuallyUnreadSessionKeysRef.current.delete(key)
          else manuallyUnreadSessionKeysRef.current.add(key)
          markSessionRead(
            session.projectId,
            session.provider,
            session.id,
            unread,
          )
        },
      }
      const pinItem: ContextMenuItem = {
        label: session.pinned ? 'Unpin session' : 'Pin session',
        onSelect: () =>
          setSessionPinned(
            session.projectId,
            session.provider,
            session.id,
            !session.pinned,
          ),
      }
      if (session.provider === 'shell') {
        const items: ContextMenuItem[] = [
          readItem,
          pinItem,
          {
            label: session.archived ? 'Unarchive session' : 'Archive session',
            onSelect: async () => {
              await api.setSessionArchived(
                session.provider,
                session.id,
                !session.archived,
              )
              await refreshSessions(session.projectId)
            },
          },
          {
            label: 'Rename session',
            onSelect: () => {
              setPromptReq({
                title: 'Rename session',
                initialValue: session.title,
                placeholder: 'Session title',
                onSubmit: (next) => {
                  void (async () => {
                    await api.setSessionTitle(session.provider, session.id, next)
                    await refreshSessions(session.projectId)
                  })()
                },
              })
            },
          },
          {
            label: 'Reveal in Finder',
            onSelect: () => void api.revealInFinder(session.projectId),
          },
          {
            label: 'Move to Junk',
            danger: true,
            onSelect: async () => {
              if (
                settings.confirmSessionDelete &&
                !(await api.confirm({
                  message: `Move "${session.title}" to Junk?`,
                  detail:
                    'This session can be restored from Settings for 30 days.',
                  confirmLabel: 'OK',
                  destructive: true,
                }))
              ) {
                return
              }
              await api.deleteSession(session.provider, session.id)
              await refreshSessions(session.projectId)
              await refreshProjects()
              const k = paneKeyFor(session.provider, session.projectId, session.id)
              closePane(k)
            },
          },
        ]
        setCtxMenu({ x: e.clientX, y: e.clientY, items })
        return
      }
      const canDeleteSession =
        providerDefs.find((p) => p.id === session.provider)?.canDeleteSessions ??
        false
      const items: ContextMenuItem[] = [
        readItem,
        pinItem,
        {
          label: session.archived ? 'Unarchive session' : 'Archive session',
          onSelect: async () => {
            await api.setSessionArchived(
              session.provider,
              session.id,
              !session.archived,
            )
            await refreshSessions(session.projectId)
          },
        },
        {
          label: 'Rename session',
          onSelect: () => {
            setPromptReq({
              title: 'Rename session',
              initialValue: session.title,
              placeholder: 'Session title',
              onSubmit: (next) => {
                void (async () => {
                  await api.setSessionTitle(session.provider, session.id, next)
                  await refreshSessions(session.projectId)
                })()
              },
            })
          },
        },
        {
          label: 'Move to Junk',
          danger: true,
          disabled: !canDeleteSession,
          onSelect: async () => {
            if (!canDeleteSession) return
            if (
              !settings.confirmSessionDelete ||
              (await api.confirm({
                message: `Move "${session.title}" to Junk?`,
                detail:
                  'This session can be restored from Settings for 30 days.',
                confirmLabel: 'OK',
                destructive: true,
              }))
            ) {
              await api.deleteSession(session.provider, session.id)
              await refreshSessions(session.projectId)
              await refreshProjects()
              // Close any pane resuming this session.
              const k = paneKeyFor(session.provider, session.projectId, session.id)
              closePane(k)
            }
          },
        },
      ]
      setCtxMenu({ x: e.clientX, y: e.clientY, items })
    },
    [
      closePane,
      refreshSessions,
      refreshProjects,
      selectedSessions,
      providerDefs,
      bulkArchiveSessions,
      bulkDeleteSessions,
      markSessionRead,
      setSessionPinned,
      settings.confirmSessionDelete,
    ],
  )

  const onLivePaneContext = useCallback(
    (pane: LivePane, e: React.MouseEvent) => {
      e.preventDefault()
      setCtxMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            label: 'Reveal in Finder',
            onSelect: () => void api.revealInFinder(pane.projectPath),
          },
          {
            label: 'Close pane',
            danger: true,
            onSelect: () => closePane(pane.openPaneKey),
          },
        ],
      })
    },
    [closePane],
  )

  const onReorderProjects = useCallback(
    async (orderedIds: string[]) => {
      setProjects((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]))
        const ordered: Project[] = []
        for (const id of orderedIds) {
          const p = byId.get(id)
          if (p) {
            ordered.push(p)
            byId.delete(id)
          }
        }
        return [...ordered, ...byId.values()]
      })
      await api.reorderProjects(orderedIds)
    },
    [setProjects],
  )

  // ---- Active selection passthrough -----------------------------------

  const activePane = activeKey ? openPanes.get(activeKey) : null
  const activeProject = activePane
    ? projects.find((p) => p.id === activePane.projectPath)
    : null
  // The explorer shows the explicitly clicked folder when set, otherwise tracks
  // the active pane's project.
  const explorerProject =
    (explorerProjectId
      ? projects.find((p) => p.id === explorerProjectId)
      : null) ?? activeProject
  // A freshly-started pane has no resumeSessionId, but once reconciled its live
  // entry carries the real id — fall back to that so the breadcrumb and sidebar
  // highlight track the running session.
  const activeSessionId = activePane
    ? (activePane.resumeSessionId ??
      livePanes.find((p) => p.openPaneKey === activePane.key)?.resolvedSessionId)
    : undefined
  const activeSession =
    activePane && activeSessionId
      ? (sessionsByProject[activePane.projectPath] ?? []).find(
          (s) => s.provider === activePane.provider && s.id === activeSessionId,
        )
      : null

  const sidebarSelection = useMemo(
    () =>
      activePane
        ? {
            paneKey: activePane.key,
            projectId: activePane.projectPath,
            sessionId: activeSessionId,
            provider: activePane.provider,
          }
        : null,
    [activePane, activeSessionId],
  )

  return (
    <div className="app">
      <div className="chrome">
        <div className="chrome-traffic-spacer" />
        <button
          className="chrome-btn"
          title={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar (⌘\\)'}
          aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
          onClick={() => setSidebarCollapsed((v) => !v)}
        >
          <DrawerIcon active={!sidebarCollapsed} />
        </button>
        <button
          className="chrome-btn"
          title="Back in pane history"
          aria-label="Back in pane history"
          onClick={goBack}
          disabled={!canGoBack}
        >
          <ArrowLeftIcon size={15} />
        </button>
        <button
          className="chrome-btn"
          title="Forward in pane history"
          aria-label="Forward in pane history"
          onClick={goForward}
          disabled={!canGoForward}
        >
          <ArrowRightIcon size={15} />
        </button>
        <button
          className="chrome-btn"
          title="Close inactive panes"
          aria-label="Close inactive panes"
          onClick={closeInactivePanes}
          disabled={openPanes.size <= 1}
        >
          <CloseIcon size={15} />
        </button>
        <div className="chrome-breadcrumb">
          {activeProject && (
            <>
              {activePane && <ProviderIcon provider={activePane.provider} size={14} />}
              <span className="crumb-project">{activeProject.name}</span>
              <span className="sep">/</span>
              <span className="crumb-session">
                {activeSession
                  ? activeSession.title
                  : `new ${activePane ? providerLabel(activePane.provider) : ''} session`}
              </span>
            </>
          )}
        </div>
        <button
          className="chrome-btn"
          title={explorerVisible ? 'Hide file explorer' : 'Show file explorer'}
          aria-label={explorerVisible ? 'Hide file explorer' : 'Show file explorer'}
          onClick={toggleExplorer}
        >
          <ExplorerIcon active={explorerVisible} />
        </button>
      </div>

      <div className="body">
        {!sidebarCollapsed && (
          <>
            <aside
              className="sidebar-wrap"
              style={{ width: sidebarWidth }}
            >
              <Sidebar
                loading={initialLoading}
                projects={sidebarProjects}
                sessionsByProject={sessionsByProject}
                pinnedSessions={pinnedSessions}
                projectNames={projectNames}
                livePanes={livePanes}
                active={sidebarSelection}
                selectedProjects={selectedProjects}
                selectedSessionKeys={selectedSessionKeys}
                expanded={expanded}
                expandedSessions={expandedSessions}
                showArchivedProjects={showArchivedProjects}
                showArchivedSessions={showArchivedSessions}
                sessionListLimit={settings.sessionListLimit ?? 6}
                onProjectClick={onProjectClick}
                onSelectSession={onSelectSession}
                onSelectLivePane={onSelectLivePane}
                onNewSessionInProject={onNewSessionInProject}
                onProjectContext={onProjectContext}
                onSessionContext={onSessionContext}
                onLivePaneContext={onLivePaneContext}
                onClearSelections={clearSelections}
                onBulkArchiveSessions={bulkArchiveSessions}
                onBulkDeleteSessions={bulkDeleteSessions}
                onDeleteSession={moveSessionToJunk}
                onBulkArchiveProjects={bulkArchiveProjects}
                onToggleExpandedSessions={onToggleExpandedSessions}
                onOpenSearch={onOpenSearch}
                onOpenSettings={onOpenSettings}
                onOpenSchedules={onOpenSchedules}
                onOpenNewSessionMenu={onOpenNewSessionMenu}
                onAddProject={onAddProject}
                onReorderProjects={onReorderProjects}
              />
            </aside>
            <div
              className="resize-handle"
              onMouseDown={onResizeStart}
              title="Drag to resize"
            />
          </>
        )}

        <main className="pane">
          {updateReady && (
            <div className="update-banner" role="status" aria-live="polite">
              <span>Update {updateReady} downloaded — restart to install</span>
              <button onClick={() => setUpdateReady(null)}>Dismiss</button>
            </div>
          )}
          <div className="terminal-stack">
            {openPanes.size === 0 ? (
              <div className="placeholder">
                <img className="placeholder-logo" src={shellsightLogo} alt="" />
                {providerAvail &&
                projects.length === 0 &&
                providerDefs
                  .filter((p) => p.id !== 'shell')
                  .every((p) => !providerAvail[p.id]) ? (
                  <div className="no-cli">
                    <div className="no-cli-title">No provider CLIs found</div>
                    <div className="no-cli-body">
                      ShellSight couldn&apos;t find <code>claude</code>,{' '}
                      <code>codex</code>, or <code>opencode</code> on your PATH.
                      Install at least one, then reopen ShellSight:
                    </div>
                    <ul className="no-cli-links">
                      <li>
                        <a href="https://claude.com/product/claude-code">
                          Claude Code
                        </a>
                      </li>
                      <li>
                        <a href="https://developers.openai.com/codex/cli">
                          Codex CLI
                        </a>
                      </li>
                      <li>
                        <a href="https://opencode.ai">OpenCode</a>
                      </li>
                    </ul>
                    <div className="no-cli-hint">
                      Already installed? Set its command path in Settings →
                      Providers.
                    </div>
                  </div>
                ) : (
                  <>
                    <div>Select a session or start a new one.</div>
                    <div className="placeholder-kbd">⌘K to search</div>
                  </>
                )}
              </div>
            ) : (
              Array.from(openPanes.values()).map((p) => (
                <div
                  key={p.key}
                  className={`pane-slot${
                    p.key === activeKey ? ' active' : ''
                  }`}
                >
                  <Terminal
                    provider={p.provider}
                    projectPath={p.projectPath}
                    resumeSessionId={p.resumeSessionId}
                    active={p.key === activeKey}
                    settings={settings}
                    onPaneId={(pid) =>
                      onPaneStarted(
                        pid,
                        p.key,
                        p.provider,
                        p.projectPath,
                        p.resumeSessionId,
                        sessionsByProject[p.projectPath]
                          ? sessionsByProject[p.projectPath]
                              .filter((s) => s.provider === p.provider)
                              .map((s) => s.id)
                          : undefined,
                      )
                    }
                    onWaitingChange={setPaneWaiting}
                    onExit={() => closePane(p.key)}
                  />
                </div>
              ))
            )}
          </div>
        </main>
        {explorerVisible && (
          <>
            <div
              className="resize-handle"
              onMouseDown={onExplorerResizeStart}
              title="Drag to resize"
            />
            <div className="explorer-wrap" style={{ width: explorerWidth }}>
              <ExplorerPanel
                projectPath={explorerProject?.path ?? null}
                projectName={explorerProject?.name}
              />
            </div>
          </>
        )}
      </div>

      {searchOpen && (
        <SearchPalette
          open
          projects={projects}
          onClose={() => setSearchOpen(false)}
          onSelectProject={(path) => {
            setExpanded((prev) => {
              const next = new Set(prev)
              next.add(path)
              return next
            })
            setExplorerProjectId(path)
            showExplorer()
            void refreshSessions(path)
          }}
          onSelectSession={(projectPath, provider, sessionId) => {
            setExpanded((prev) => {
              const next = new Set(prev)
              next.add(projectPath)
              return next
            })
            void refreshSessions(projectPath)
              .then(() => onSelectSession(projectPath, provider, sessionId))
              .catch((err) =>
                console.error('[search] open session failed:', err),
              )
          }}
        />
      )}

      {panePaletteOpen && (
        <PanePalette
          panes={Array.from(openPanes.values())}
          activeKey={activeKey}
          projects={projects}
          sessionsByProject={sessionsByProject}
          onClose={() => setPanePaletteOpen(false)}
          onSelect={(key) => {
            focusPaneKey(key)
            setPanePaletteOpen(false)
          }}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          open
          projects={projects}
          providers={providerDefs}
          showArchivedProjects={showArchivedProjects}
          showArchivedSessions={showArchivedSessions}
          onToggleArchivedProjects={() => setShowArchivedProjects((v) => !v)}
          onToggleArchivedSessions={() => setShowArchivedSessions((v) => !v)}
          onProjectsChanged={refreshProjects}
          onSessionsChanged={refreshSessions}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {schedulesOpen && (
        <SchedulesPanel
          open
          projects={projects}
          providers={providerDefs}
          onClose={() => setSchedulesOpen(false)}
        />
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {newSessionMenu && (
        <NewSessionMenu
          x={newSessionMenu.x}
          y={newSessionMenu.y}
          defaultProvider={settings.defaultProvider}
          providers={providerDefs}
          onClose={() => setNewSessionMenu(null)}
          onPick={onPickNewProvider}
        />
      )}

      <PromptDialog request={promptReq} onClose={() => setPromptReq(null)} />
    </div>
  )
}

function DrawerIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line
        x1="10"
        y1="4"
        x2="10"
        y2="20"
        style={{
          stroke: active ? 'var(--accent)' : 'currentColor',
        }}
      />
    </svg>
  )
}

function ExplorerIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line
        x1="15"
        y1="4"
        x2="15"
        y2="20"
        style={{
          stroke: active ? 'var(--accent)' : 'currentColor',
        }}
      />
    </svg>
  )
}

function PanePalette({
  panes,
  activeKey,
  projects,
  sessionsByProject,
  onClose,
  onSelect,
}: {
  panes: OpenPane[]
  activeKey: string | null
  projects: Project[]
  sessionsByProject: Record<string, Session[]>
  onClose(): void
  onSelect(key: string): void
}) {
  const [idx, setIdx] = useState(() =>
    Math.max(0, panes.findIndex((p) => p.key === activeKey)),
  )
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIdx((i) => Math.min(i + 1, panes.length - 1))
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIdx((i) => Math.max(i - 1, 0))
    }
    if (e.key === 'Enter' && panes[idx]) {
      e.preventDefault()
      onSelect(panes[idx].key)
    }
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette-input"
          value=""
          readOnly
          placeholder="Switch panes..."
          onKeyDown={onKeyDown}
        />
        <div className="palette-results">
          {panes.map((pane, i) => {
            const project = projects.find((p) => p.id === pane.projectPath)
            const session = pane.resumeSessionId
              ? sessionsByProject[pane.projectPath]?.find(
                  (s) => s.id === pane.resumeSessionId,
                )
              : undefined
            return (
              <div
                key={pane.key}
                className={`palette-row${i === idx ? ' active' : ''}`}
                onMouseEnter={() => setIdx(i)}
                onClick={() => onSelect(pane.key)}
              >
                <ProviderIcon provider={pane.provider} size={14} />
                <div className="palette-text">
                  <div className="palette-title">
                    {session?.title ?? `new ${providerLabel(pane.provider)} session`}
                  </div>
                  <div className="palette-path">
                    {project?.name ?? pane.projectPath}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
