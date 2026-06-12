import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LivePane, Project, Session } from '@shared/types'
import { relativeTime } from '../util/time'
import { FolderIcon } from './FolderIcon'
import { PlusIcon } from './Icons'
import { ProviderIcon, providerLabel } from './ProviderIcon'
import { nextNavIndex } from '../util/sidebar-nav'
import { didSessionOrderChange } from '../util/session-animation'
import { sessionStatusKind } from '../util/session-status'
import { sessionKeyFor } from '../util/paneKeys'

/** How long a typed prefix stays "live" before the next letter starts a fresh
 *  search (and a repeat of the same letter cycles through matches instead). */
const TYPEAHEAD_TIMEOUT_MS = 500

interface ActiveSelection {
  paneKey?: string
  projectId: string
  sessionId?: string
  provider: string
}

interface Props {
  /** Startup load in progress (project list + session discovery). Drives the
   *  sidebar loading indicator. */
  loading: boolean
  projects: Project[]
  sessionsByProject: Record<string, Session[]>
  /** Flat list of pinned sessions across every project (derived in App). */
  pinnedSessions: Session[]
  /** Project id → display name, for prefixing pinned-session titles. */
  projectNames: Record<string, string>
  livePanes: LivePane[]
  active: ActiveSelection | null
  /** Multi-select state. */
  selectedProjects: Set<string>
  /** Keys are `${provider}:${projectId}:${sessionId}`. */
  selectedSessionKeys: Set<string>
  expanded: Set<string>
  showArchivedProjects: boolean
  showArchivedSessions: boolean
  expandedSessions: Set<string>
  /** Max sessions shown per project before the "Show N more" toggle. */
  sessionListLimit: number
  onProjectClick(project: Project, e: React.MouseEvent): void
  onSelectSession(
    projectId: string,
    provider: string,
    sessionId: string,
    e?: React.MouseEvent,
  ): void
  onSelectLivePane(paneId: string): void
  onNewSessionInProject(projectId: string, e: React.MouseEvent): void
  onProjectContext(project: Project, e: React.MouseEvent): void
  onSessionContext(session: Session, e: React.MouseEvent): void
  onLivePaneContext(pane: LivePane, e: React.MouseEvent): void
  onToggleExpandedSessions(projectId: string): void
  onOpenSearch(): void
  onOpenSettings(): void
  onOpenSchedules(): void
  onOpenNewSessionMenu(e: React.MouseEvent): void
  onAddProject(): void
  onReorderProjects(orderedIds: string[]): void
  onClearSelections(): void
  onBulkArchiveSessions(archive: boolean): void | Promise<void>
  onBulkDeleteSessions(): void | Promise<void>
  /** Move a single (keyboard-focused) session to Junk. */
  onDeleteSession(session: Session): void | Promise<void>
  onBulkArchiveProjects(archive: boolean): void | Promise<void>
}

/** Project-scoped session keys whose live pane is actively working. Drives the
 *  pulsing "running" dot, which takes precedence over the unread dot. */
function runningSessionIdSet(livePanes: LivePane[]): Set<string> {
  const ids = new Set<string>()
  for (const lp of livePanes) {
    if (lp.activity !== 'busy' && lp.activity !== 'starting') continue
    if (lp.sessionId)
      ids.add(sessionKeyFor(lp.provider, lp.projectPath, lp.sessionId))
    if (lp.resolvedSessionId)
      ids.add(sessionKeyFor(lp.provider, lp.projectPath, lp.resolvedSessionId))
  }
  return ids
}

/** Project-scoped session keys whose live pane is stalled at a prompt waiting
 *  for the user (e.g. an approval request). Drives the "needs you" dot, which
 *  takes precedence over the amber running dot — the agent has stopped working and
 *  wants input, even though its TUI may still be redrawing (and thus "busy"). */
function waitingSessionIdSet(livePanes: LivePane[]): Set<string> {
  const ids = new Set<string>()
  for (const lp of livePanes) {
    if (!lp.waitingForInput) continue
    if (lp.sessionId)
      ids.add(sessionKeyFor(lp.provider, lp.projectPath, lp.sessionId))
    if (lp.resolvedSessionId)
      ids.add(sessionKeyFor(lp.provider, lp.projectPath, lp.resolvedSessionId))
  }
  return ids
}

// Memoized: App re-renders on every pty activity/session refresh, and an
// unmemoized sidebar re-runs every ProjectNode's FLIP measurement pass
// (forced layout) each time. Props are kept referentially stable in App.
export const Sidebar = memo(SidebarImpl)

function SidebarImpl(props: Props) {
  const {
    projects,
    sessionsByProject,
    pinnedSessions,
    projectNames,
    livePanes,
    active,
    selectedProjects,
    selectedSessionKeys,
    expanded,
    showArchivedProjects,
    showArchivedSessions,
    expandedSessions,
    sessionListLimit,
  } = props

  const visible = projects.filter((p) => showArchivedProjects || !p.archived)
  // Global running/waiting sets, for the pinned section (which spans all projects).
  const runningIds = runningSessionIdSet(livePanes)
  const waitingIds = waitingSessionIdSet(livePanes)
  // Sessions shown under a project node: hide archived (unless toggled) and
  // hide pinned ones — a pinned session lives in the Pinned section instead.
  const inProjectList = (s: Session) =>
    (showArchivedSessions || !s.archived) && !s.pinned
  // Projects with at least one pinned session, so a node whose in-tree list is
  // empty only because everything's pinned doesn't claim "No sessions yet".
  const projectsWithPins = new Set(pinnedSessions.map((s) => s.projectId))

  // Drag-and-drop. The drop target records which half of the folder row the
  // cursor is over so the indicator line — and the actual insertion — land on
  // the same edge (top = before, bottom = after), in either drag direction.
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{
    id: string
    after: boolean
  } | null>(null)
  const dropTargetRef = useRef<{ id: string; after: boolean } | null>(null)
  dropTargetRef.current = dropTarget

  const onDragStart = (id: string, e: React.DragEvent) => {
    setDragId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }
  const onDragOver = (id: string, e: React.DragEvent) => {
    if (!dragId || dragId === id) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    // Measure against the header row (not the whole node, which grows when the
    // folder is expanded) so the midpoint stays at the visible row.
    const row =
      (e.currentTarget as HTMLElement).querySelector('.project-row') ??
      e.currentTarget
    const rect = (row as HTMLElement).getBoundingClientRect()
    const after = e.clientY > rect.top + rect.height / 2
    const cur = dropTargetRef.current
    if (!cur || cur.id !== id || cur.after !== after) setDropTarget({ id, after })
  }
  const onDrop = (id: string, e: React.DragEvent) => {
    e.preventDefault()
    const moved = dragId
    const target = dropTargetRef.current
    setDragId(null)
    setDropTarget(null)
    if (!moved || moved === id) return
    const after = target?.id === id ? target.after : false
    const order = visible.map((p) => p.id)
    const fromIdx = order.indexOf(moved)
    if (fromIdx < 0) return
    // Remove first, then resolve the target index against the shortened array so
    // the insertion point is correct regardless of drag direction.
    order.splice(fromIdx, 1)
    const targetIdx = order.indexOf(id)
    if (targetIdx < 0) return
    order.splice(after ? targetIdx + 1 : targetIdx, 0, moved)
    const archivedIds = projects
      .filter((p) => !visible.includes(p))
      .map((p) => p.id)
    props.onReorderProjects([...order, ...archivedIds])
  }
  const onDragEnd = () => {
    setDragId(null)
    setDropTarget(null)
  }

  // ---- Keyboard navigation (up/down to move a highlight, Enter to open) ----
  // Only active while the sidebar itself holds focus, so it never steals the
  // arrow keys a focused terminal needs. The highlight is a cursor distinct
  // from the open/active session; Enter opens whatever it lands on.
  const asideRef = useRef<HTMLElement>(null)
  const [navFocused, setNavFocused] = useState(false)
  const [cursor, setCursor] = useState<{ projectId: string; key: string } | null>(
    null,
  )
  // How the session cursor last moved. Keyboard/typeahead navigation scrolls the
  // (possibly off-screen) target into view; a pointer click must not — the row is
  // already where the user clicked, and scrolling it mid expand-animation (e.g. a
  // brand-new session whose list is still growing) yanks the pane disorientingly.
  const cursorSource = useRef<'keyboard' | 'pointer'>('keyboard')
  // Type-to-find cursor for projects (folders): the id of the project the last
  // typed prefix landed on, scrolled into view and ringed. Distinct from the
  // session `cursor` above — a typed letter targets folder names, not sessions.
  const [projectCursor, setProjectCursor] = useState<string | null>(null)
  const typeaheadRef = useRef({ query: '', lastAt: 0 })

  // Flat list of navigable session rows in the order they're rendered: every
  // expanded project's visible sessions (plus its overflow when expanded).
  // Pinned and live-shell rows are skipped — they open via other mechanisms.
  const navList: {
    projectId: string
    provider: string
    sessionId: string
    key: string
  }[] = []
  for (const p of visible) {
    if (!expanded.has(p.id)) continue
    const sorted = (sessionsByProject[p.id] ?? [])
      .filter(inProjectList)
      .sort((a, b) => b.updatedAt - a.updatedAt)
    const limit = expandedSessions.has(p.id) ? sorted.length : sessionListLimit
    for (const s of sorted.slice(0, limit)) {
      navList.push({
        projectId: p.id,
        provider: s.provider,
        sessionId: s.id,
        key: sessionKeyFor(s.provider, p.id, s.id),
      })
    }
  }

  const activeKeyStr =
    active?.sessionId != null
      ? sessionKeyFor(active.provider, active.projectId, active.sessionId)
      : null
  const activeIndex = activeKeyStr
    ? navList.findIndex(
        (e) => e.projectId === active?.projectId && e.key === activeKeyStr,
      )
    : -1
  const cursorIndex = cursor
    ? navList.findIndex(
        (e) => e.projectId === cursor.projectId && e.key === cursor.key,
      )
    : -1

  // The keyboard cursor is revealed on the first arrow press (below), never on
  // focus — focusing the sidebar by clicking (including right-clicking a row)
  // must not scroll the list or flash a highlight onto the off-screen active
  // session. The first arrow seeds the cursor relative to the active row.
  // Move the type-to-find ring to the next project whose name starts with the
  // running prefix, scrolling it into view. Mirrors the Explorer's behavior:
  // letters within the timeout build a prefix; the same letter repeated cycles.
  const focusProjectByTypeahead = (rawChar: string) => {
    const char = rawChar.toLowerCase()
    const now = performance.now()
    const { query, lastAt } = typeaheadRef.current
    const withinTimeout = now - lastAt <= TYPEAHEAD_TIMEOUT_MS
    const cycleSingleLetter = withinTimeout && query.length === 1 && query === char
    const prefix = cycleSingleLetter ? char : `${withinTimeout ? query : ''}${char}`
    typeaheadRef.current = { query: prefix, lastAt: now }

    const matches = visible.filter((p) => p.name.toLowerCase().startsWith(prefix))
    if (matches.length === 0) return
    const currentIdx = matches.findIndex((p) => p.id === projectCursor)
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % matches.length : 0
    setNavFocused(true)
    setProjectCursor(matches[nextIdx].id)
    // The folder ring and the session cursor are mutually exclusive highlights.
    setCursor(null)
  }

  const onSidebarKeyDown = (e: React.KeyboardEvent) => {
    // Leave real controls (buttons, inline rename inputs) to their own handlers.
    const tag = (e.target as HTMLElement).tagName
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')
      return

    // Type-to-find a folder: any single printable character seeds (or extends)
    // a prefix that scrolls to the next project whose name matches. Repeating
    // the same letter cycles through matches. Named keys ('ArrowDown', 'Enter',
    // …) have length > 1 and fall through to the navigation handlers below.
    if (
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      e.key.length === 1 &&
      e.key !== ' '
    ) {
      e.preventDefault()
      focusProjectByTypeahead(e.key)
      return
    }

    if (
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'Enter' &&
      e.key !== 'Delete' &&
      e.key !== 'Backspace'
    )
      return

    if (e.key === 'Delete' || e.key === 'Backspace') {
      // Multi-select takes priority; otherwise fall back to the keyboard-cursor
      // (focused) row so a plain click + Delete junks that session.
      if (selectedSessionKeys.size > 0) {
        e.preventDefault()
        void props.onBulkDeleteSessions()
        return
      }
      const entry = navList[cursorIndex]
      const session = entry
        ? (sessionsByProject[entry.projectId] ?? []).find(
            (s) => s.provider === entry.provider && s.id === entry.sessionId,
          )
        : undefined
      if (session) {
        e.preventDefault()
        void props.onDeleteSession(session)
      }
      return
    }

    if (navList.length === 0) return

    if (e.key === 'Enter') {
      const entry = navList[cursorIndex]
      if (entry) {
        e.preventDefault()
        props.onSelectSession(entry.projectId, entry.provider, entry.sessionId)
      }
      return
    }

    e.preventDefault()
    // Reveal (and keep) the keyboard cursor only while arrow-navigating.
    setNavFocused(true)
    setProjectCursor(null)
    const nextIdx = nextNavIndex(
      e.key as 'ArrowDown' | 'ArrowUp',
      cursorIndex,
      activeIndex,
      navList.length,
    )
    const next = navList[nextIdx]
    if (next) {
      cursorSource.current = 'keyboard'
      setCursor({ projectId: next.projectId, key: next.key })
    }
  }

  // A plain click on a session row opens it in the terminal and moves the
  // keyboard cursor there. Modified clicks keep the multi-select behavior.
  const onSessionClick = (
    projectId: string,
    provider: string,
    sessionId: string,
    e: React.MouseEvent,
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      props.onSelectSession(projectId, provider, sessionId, e)
      return
    }
    const session = (sessionsByProject[projectId] ?? []).find(
      (s) => s.provider === provider && s.id === sessionId,
    )
    if (!session) return
    cursorSource.current = 'pointer'
    setNavFocused(true)
    setCursor({
      projectId,
      key: sessionKeyFor(session.provider, projectId, sessionId),
    })
    // Keep keyboard focus on the sidebar so arrow keys navigate immediately
    // (a click would otherwise leave focus wherever it was).
    asideRef.current?.focus({ preventScroll: true })
    props.onSelectSession(projectId, provider, sessionId, e)
  }

  const highlightedKeyFor = (projectId: string) =>
    navFocused && cursor?.projectId === projectId ? cursor.key : null

  const showProjectBar = selectedProjects.size > 0
  const showSessionBar = selectedSessionKeys.size > 0

  return (
    <aside
      ref={asideRef}
      className="sidebar"
      tabIndex={0}
      onBlur={(e) => {
        // Ignore focus moving between elements inside the sidebar; only drop the
        // highlight when focus actually leaves (e.g. into a terminal).
        if (!asideRef.current?.contains(e.relatedTarget as Node | null))
          setNavFocused(false)
      }}
      onKeyDown={onSidebarKeyDown}
    >
      <div className="sidebar-actions">
        <button className="action-row" onClick={props.onOpenNewSessionMenu}>
          <SidebarIcon name="new" />
          <span>New session</span>
        </button>
        <button className="action-row" onClick={props.onOpenSearch}>
          <SidebarIcon name="search" />
          <span>Search</span>
          <span className="action-kbd">⌘K</span>
        </button>
        <button className="action-row" onClick={props.onOpenSchedules}>
          <SidebarIcon name="automation" />
          <span>Automations</span>
        </button>
        <button className="action-row" onClick={props.onAddProject}>
          <SidebarIcon name="add" />
          <span>Add Project</span>
        </button>
      </div>

      <div className="sidebar-divider" />

      <div className="sidebar-scroll">
        {props.loading && (
          <div className="sidebar-loading" role="status" aria-live="polite">
            <span className="sidebar-loading-spinner" aria-hidden="true" />
            <span>Loading sessions…</span>
          </div>
        )}
        {pinnedSessions.length > 0 && (
          <div className="pinned-section">
            <div className="section-label">Pinned</div>
            {pinnedSessions.map((s) => (
              <PinnedRow
                key={sessionKeyFor(s.provider, s.projectId, s.id)}
                session={s}
                projectName={projectNames[s.projectId] ?? s.projectId}
                isActive={
                  active?.projectId === s.projectId &&
                  active?.provider === s.provider &&
                  active?.sessionId === s.id
                }
                isRunning={runningIds.has(
                  sessionKeyFor(s.provider, s.projectId, s.id),
                )}
                isWaiting={waitingIds.has(
                  sessionKeyFor(s.provider, s.projectId, s.id),
                )}
                onSelect={(e) =>
                  props.onSelectSession(s.projectId, s.provider, s.id, e)
                }
                onContext={(e) => props.onSessionContext(s, e)}
              />
            ))}
          </div>
        )}
        {pinnedSessions.length > 0 && visible.length > 0 && (
          <div className="section-label">Projects</div>
        )}
        {visible.length === 0 ? (
          <div className="empty">
            No projects yet. Click <strong>Add Project</strong>, or start a
            session in any folder via the CLI — it will appear here.
          </div>
        ) : (
          visible.map((p) => {
            const sessions = (sessionsByProject[p.id] ?? []).filter(inProjectList)
            const projectLivePanes = livePanes.filter(
              (lp) => lp.projectPath === p.id,
            )
            return (
              <ProjectNode
                key={p.id}
                project={p}
                sessions={sessions}
                hasPinned={projectsWithPins.has(p.id)}
                livePanes={projectLivePanes}
                expanded={expanded.has(p.id)}
                expandedSessions={expandedSessions.has(p.id)}
                sessionListLimit={sessionListLimit}
                highlightedKey={highlightedKeyFor(p.id)}
                highlightAutoScroll={cursorSource.current === 'keyboard'}
                typeaheadFocused={navFocused && projectCursor === p.id}
                active={active}
                isProjectSelected={selectedProjects.has(p.id)}
                selectedSessionKeys={selectedSessionKeys}
                draggable
                dragging={dragId === p.id}
                dragOver={dropTarget?.id === p.id}
                dragOverAfter={dropTarget?.id === p.id ? dropTarget.after : false}
                onDragStart={(e) => onDragStart(p.id, e)}
                onDragOver={(e) => onDragOver(p.id, e)}
                onDrop={(e) => onDrop(p.id, e)}
                onDragEnd={onDragEnd}
                onProjectClick={(e) => props.onProjectClick(p, e)}
                onSelectSession={(provider, id, e) =>
                  onSessionClick(p.id, provider, id, e)
                }
                onOpenSession={(provider, id) =>
                  props.onSelectSession(p.id, provider, id)
                }
                onSelectLivePane={(pid) => props.onSelectLivePane(pid)}
                onNewSession={(e) => props.onNewSessionInProject(p.id, e)}
                onProjectContext={(e) => props.onProjectContext(p, e)}
                onSessionContext={(s, e) => props.onSessionContext(s, e)}
                onLivePaneContext={(pane, e) =>
                  props.onLivePaneContext(pane, e)
                }
                onToggleExpandedSessions={() =>
                  props.onToggleExpandedSessions(p.id)
                }
              />
            )
          })
        )}
      </div>

      {/* Bulk-action bar — only when something's selected. */}
      {(showProjectBar || showSessionBar) && (
        <div className="bulk-bar">
          <span className="bulk-count">
            {showProjectBar
              ? `${selectedProjects.size} project${
                  selectedProjects.size === 1 ? '' : 's'
                }`
              : `${selectedSessionKeys.size} session${
                  selectedSessionKeys.size === 1 ? '' : 's'
                }`}
            <span className="bulk-hint"> · selected</span>
          </span>
          <div className="bulk-actions">
            {showProjectBar ? (
              <button
                onClick={() => props.onBulkArchiveProjects(true)}
                title="Archive selected projects"
              >
                Archive
              </button>
            ) : (
              <>
                <button onClick={() => props.onBulkArchiveSessions(true)}>
                  Archive
                </button>
                <button
                  className="danger-text"
                  onClick={() => props.onBulkDeleteSessions()}
                >
                  Junk
                </button>
              </>
            )}
            <button className="clear" onClick={props.onClearSelections}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="sidebar-footer">
        <button className="footer-row" onClick={props.onOpenSettings}>
          <SidebarIcon name="settings" />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  )
}

function SidebarIcon({
  name,
}: {
  name: 'new' | 'search' | 'automation' | 'add' | 'settings'
}) {
  return (
    <span className="action-icon" aria-hidden="true">
      <svg viewBox="0 0 16 16" focusable="false">
        {name === 'new' && (
          <>
            <path d="M3 11.5 10.8 3.7a1.4 1.4 0 0 1 2 2L5 13.5l-2.5.5.5-2.5Z" />
            <path d="m9.8 4.7 1.5 1.5" />
          </>
        )}
        {name === 'search' && (
          <>
            <circle cx="7" cy="7" r="4" />
            <path d="m10.2 10.2 3 3" />
          </>
        )}
        {name === 'automation' && (
          <>
            <circle cx="8" cy="8" r="5.5" />
            <path d="M8 4.8V8l2.2 1.4" />
            <path d="M4.2 2.3 2.5 4" />
            <path d="m11.8 2.3 1.7 1.7" />
          </>
        )}
        {name === 'add' && (
          <>
            <path d="M8 3v10" />
            <path d="M3 8h10" />
          </>
        )}
        {name === 'settings' && (
          <>
            <circle cx="8" cy="8" r="2.2" />
            <path d="M6.9 1.8h2.2l.4 1.7c.5.2.9.4 1.3.7l1.6-.7 1.1 1.9-1.3 1.1c.1.5.1 1 0 1.5l1.3 1.1-1.1 1.9-1.6-.7c-.4.3-.8.5-1.3.7l-.4 1.7H6.9L6.5 11c-.5-.2-.9-.4-1.3-.7l-1.6.7-1.1-1.9L3.8 8c-.1-.5-.1-1 0-1.5L2.5 5.4l1.1-1.9 1.6.7c.4-.3.8-.5 1.3-.7l.4-1.7Z" />
          </>
        )}
      </svg>
    </span>
  )
}

interface NodeProps {
  project: Project
  sessions: Session[]
  /** The project has pinned sessions (shown in the Pinned section), so an
   *  empty in-tree list means "all pinned", not "no sessions yet". */
  hasPinned: boolean
  livePanes: LivePane[]
  expanded: boolean
  expandedSessions: boolean
  sessionListLimit: number
  /** Key of the keyboard-highlighted session in this project, if any. */
  highlightedKey: string | null
  /** Whether the highlight should scroll into view (keyboard nav) or stay put
   * (pointer click — the row is already visible where the user clicked). */
  highlightAutoScroll: boolean
  /** This project is the type-to-find target — ring it and scroll it in. */
  typeaheadFocused: boolean
  active: ActiveSelection | null
  isProjectSelected: boolean
  selectedSessionKeys: Set<string>
  draggable: boolean
  dragging: boolean
  dragOver: boolean
  dragOverAfter: boolean
  onDragStart(e: React.DragEvent): void
  onDragOver(e: React.DragEvent): void
  onDrop(e: React.DragEvent): void
  onDragEnd(): void
  onProjectClick(e: React.MouseEvent): void
  onSelectSession(provider: string, sessionId: string, e: React.MouseEvent): void
  /** Open the session in the terminal (Enter / double-click). */
  onOpenSession(provider: string, sessionId: string): void
  onSelectLivePane(paneId: string): void
  onNewSession(e: React.MouseEvent): void
  onProjectContext(e: React.MouseEvent): void
  onSessionContext(session: Session, e: React.MouseEvent): void
  onLivePaneContext(pane: LivePane, e: React.MouseEvent): void
  onToggleExpandedSessions(): void
}

function ProjectNode({
  project,
  sessions,
  hasPinned,
  livePanes,
  expanded,
  expandedSessions,
  sessionListLimit,
  highlightedKey,
  highlightAutoScroll,
  typeaheadFocused,
  active,
  isProjectSelected,
  selectedSessionKeys,
  draggable,
  dragging,
  dragOver,
  dragOverAfter,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onProjectClick,
  onSelectSession,
  onOpenSession,
  onSelectLivePane,
  onNewSession,
  onProjectContext,
  onSessionContext,
  onLivePaneContext,
  onToggleExpandedSessions,
}: NodeProps) {
  // Freshly-started sessions that aren't persisted yet: a "new session" pane
  // has no sessionId up front, and its provider only writes the real session to
  // disk once you interact with it (at which point `resolvedSessionId` links it
  // to a SessionRow below). Until then there's no SessionRow, so we surface the
  // live pane itself — otherwise a new session you click away from before typing
  // would vanish from the sidebar with no way back to it.
  const pendingLivePanes = livePanes.filter(
    (p) => !p.sessionId && !p.resolvedSessionId,
  )
  // Sessions whose live pane is actively working — surfaced with a pulsing
  // amber dot that takes precedence over the unread dot. A pane is "running"
  // while it's spawning or producing output; it goes idle 1.5s after the last
  // byte (e.g. Claude's spinner stops, or it's waiting at a prompt).
  const runningSessionIds = runningSessionIdSet(livePanes)
  const waitingSessionIds = waitingSessionIdSet(livePanes)
  const previousSessionOrder = useRef<string[]>([])
  const previousSessionIndex = new Map(
    previousSessionOrder.current.map((key, index) => [key, index]),
  )
  const orderedEntries = sessions.map((session, index) => {
    const key = sessionKeyFor(session.provider, project.id, session.id)
    const isLive = runningSessionIds.has(key) || waitingSessionIds.has(key)
    const previousIndex = previousSessionIndex.get(key)
    return {
      // Pin only live (running/waiting) rows to their previous slot so they
      // don't jump around disorientingly while you watch them. Everything else
      // is movable and sorts by updatedAt — so a session that just finished
      // (its updatedAt is now the freshest) rises to the top of the folder,
      // rather than being stranded below already-read sessions.
      fixed: previousIndex != null && isLive,
      index,
      key,
      previousIndex,
      session,
    }
  })
  const orderedSessions: Session[] = []
  const slots = new Array<Session | undefined>(orderedEntries.length)
  for (const entry of orderedEntries
    .filter((x) => x.fixed)
    .sort((a, b) => (a.previousIndex ?? 0) - (b.previousIndex ?? 0))) {
    let slot = Math.min(entry.previousIndex ?? entry.index, slots.length - 1)
    while (slot < slots.length && slots[slot]) slot += 1
    if (slot >= slots.length) slot = slots.findIndex((x) => !x)
    if (slot >= 0) slots[slot] = entry.session
  }
  const movable = orderedEntries
    .filter((x) => !x.fixed)
    .sort(
      (a, b) => b.session.updatedAt - a.session.updatedAt || a.index - b.index,
    )
  let movableIndex = 0
  for (let i = 0; i < slots.length; i += 1) {
    orderedSessions.push(slots[i] ?? movable[movableIndex++]?.session)
  }
  const primarySessions = orderedSessions.slice(0, sessionListLimit)
  const overflowSessions = orderedSessions.slice(sessionListLimit)
  const overflow = overflowSessions.length
  const sessionListRef = useRef<HTMLDivElement>(null)
  const previousSessionRects = useRef<Map<string, DOMRect>>(new Map())
  const projectRowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (typeaheadFocused) projectRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [typeaheadFocused])

  useLayoutEffect(() => {
    const rows = Array.from(
      sessionListRef.current?.querySelectorAll<HTMLElement>(
        ':scope > .session-row[data-session-key]',
      ) ?? [],
    )
    const nextRects = new Map<string, DOMRect>()
    const nextOrder: string[] = []

    for (const row of rows) {
      const key = row.dataset.sessionKey
      if (key) {
        nextOrder.push(key)
        nextRects.set(key, row.getBoundingClientRect())
      }
    }

    const shouldAnimate =
      didSessionOrderChange(previousSessionOrder.current, nextOrder) &&
      previousSessionRects.current.size > 0 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (shouldAnimate) {
      for (const row of rows) {
        const key = row.dataset.sessionKey
        const next = key ? nextRects.get(key) : undefined
        const previous = key ? previousSessionRects.current.get(key) : undefined
        if (!next || !previous) continue

        const deltaY = previous.top - next.top
        if (Math.abs(deltaY) < 0.5) continue

        row.style.transition = 'none'
        row.style.transform = `translateY(${deltaY}px)`
        row.getBoundingClientRect()

        requestAnimationFrame(() => {
          row.style.transition = 'transform 0.3s ease'
          row.style.transform = ''
          let cleanedUp = false
          const cleanup = () => {
            if (cleanedUp) return
            cleanedUp = true
            row.style.transition = ''
            row.removeEventListener('transitionend', cleanup)
          }
          row.addEventListener('transitionend', cleanup)
          window.setTimeout(cleanup, 350)
        })
      }
    }

    previousSessionRects.current = nextRects
    previousSessionOrder.current = nextOrder
  })

  return (
    <div
      className={`project${dragging ? ' dragging' : ''}${
        dragOver ? (dragOverAfter ? ' drag-over drag-over-after' : ' drag-over drag-over-before') : ''
      }${active?.projectId === project.id ? ' active-project' : ''}${
        isProjectSelected ? ' selected' : ''
      }`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <div
        ref={projectRowRef}
        className={`project-row${expanded ? ' expanded' : ''}${
          typeaheadFocused ? ' typeahead' : ''
        }`}
        onClick={onProjectClick}
        onContextMenu={onProjectContext}
        title={project.path}
      >
        <FolderIcon className="folder-icon" size={18} />
        <span className="name">{project.name}</span>
        <button
          className="new"
          title="New session in this project"
          onClick={(e) => {
            e.stopPropagation()
            onNewSession(e)
          }}
        >
          <PlusIcon size={13} />
        </button>
      </div>

      <div
        className={`session-list${expanded ? ' expanded' : ''}`}
        aria-hidden={!expanded}
      >
        <div className="session-list-inner" ref={sessionListRef}>
          {pendingLivePanes.map((lp) => (
            <LivePaneRow
              key={lp.paneId}
              pane={lp}
              isActive={active?.paneKey === lp.openPaneKey}
              isRunning={lp.activity === 'busy' || lp.activity === 'starting'}
              isWaiting={!!lp.waitingForInput}
              onSelect={() => onSelectLivePane(lp.paneId)}
              onContext={(e) => onLivePaneContext(lp, e)}
            />
          ))}
          {orderedSessions.length === 0 && pendingLivePanes.length === 0 ? (
            hasPinned ? null : (
              <div className="session-empty">No sessions yet</div>
            )
          ) : (
            <>
              {primarySessions.map((s) => {
                const key = sessionKeyFor(s.provider, project.id, s.id)
                return (
                  <SessionRow
                    key={key}
                    session={s}
                    isActive={
                      active?.projectId === project.id &&
                      active?.provider === s.provider &&
                      active?.sessionId === s.id
                    }
                    isRunning={runningSessionIds.has(key)}
                    isWaiting={waitingSessionIds.has(key)}
                    isSelected={selectedSessionKeys.has(key)}
                    isHighlighted={highlightedKey === key}
                    highlightAutoScroll={highlightAutoScroll}
                    onSelect={(e) => onSelectSession(s.provider, s.id, e)}
                    onOpen={() => onOpenSession(s.provider, s.id)}
                    onContext={(e) => onSessionContext(s, e)}
                  />
                )
              })}
              {overflow > 0 && (
                <div
                  className={`session-overflow${
                    expandedSessions ? ' expanded' : ''
                  }`}
                  aria-hidden={!expandedSessions}
                >
                  <div className="session-overflow-inner">
                    {overflowSessions.map((s) => {
                      const key = sessionKeyFor(s.provider, project.id, s.id)
                      return (
                        <SessionRow
                          key={key}
                          session={s}
                          isActive={
                            active?.projectId === project.id &&
                            active?.provider === s.provider &&
                            active?.sessionId === s.id
                          }
                          isRunning={runningSessionIds.has(key)}
                          isWaiting={waitingSessionIds.has(key)}
                          isSelected={selectedSessionKeys.has(key)}
                          isHighlighted={highlightedKey === key}
                          highlightAutoScroll={highlightAutoScroll}
                          onSelect={(e) => onSelectSession(s.provider, s.id, e)}
                          onOpen={() => onOpenSession(s.provider, s.id)}
                          onContext={(e) => onSessionContext(s, e)}
                        />
                      )
                    })}
                  </div>
                </div>
              )}
              {overflow > 0 && !expandedSessions && (
                <button
                  className="show-more"
                  disabled={!expanded}
                  onClick={onToggleExpandedSessions}
                >
                  Show {overflow} more
                </button>
              )}
              {overflow > 0 && expandedSessions && (
                <button
                  className="show-more"
                  disabled={!expanded}
                  onClick={onToggleExpandedSessions}
                >
                  Collapse
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

interface RowProps {
  session: Session
  isActive: boolean
  /** The session's live pane is busy/starting — shows the running dot. */
  isRunning: boolean
  /** The session's live pane is waiting at a prompt — shows the waiting dot. */
  isWaiting: boolean
  isSelected: boolean
  /** Keyboard-navigation cursor is on this row. */
  isHighlighted: boolean
  /** Scroll into view when highlighted — true for keyboard nav, false for a
   * pointer click (the row is already visible and scrolling would jump). */
  highlightAutoScroll: boolean
  onSelect(e: React.MouseEvent): void
  /** Open in the terminal (double-click). */
  onOpen(): void
  onContext(e: React.MouseEvent): void
}

/** Trailing indicator on a session row: the active row always shows time, then
 *  waiting, running, unread, otherwise the relative time. Shared by normal and
 *  pinned rows. */
function SessionStatus({
  session,
  isActive,
  isRunning,
  isWaiting,
}: {
  session: Session
  isActive: boolean
  isRunning: boolean
  isWaiting: boolean
}) {
  const status = sessionStatusKind(session, isActive, isRunning, isWaiting)
  if (status === 'waiting')
    return (
      <span
        className="waiting-dot"
        title="Waiting for your input"
        aria-label="Waiting for your input"
      />
    )
  if (status === 'running')
    return <span className="running-dot" title="Running" aria-label="Running" />
  if (status === 'unread')
    return <span className="unread-dot" title="Unread" aria-label="Unread" />
  return <span className="session-time">{relativeTime(session.updatedAt)}</span>
}

function SessionRow({
  session,
  isActive,
  isRunning,
  isWaiting,
  isSelected,
  isHighlighted,
  highlightAutoScroll,
  onSelect,
  onOpen,
  onContext,
}: RowProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (isHighlighted && highlightAutoScroll)
      ref.current?.scrollIntoView({ block: 'nearest' })
  }, [isHighlighted, highlightAutoScroll])
  return (
    <div
      ref={ref}
      className={`session-row${isActive ? ' active' : ''}${
        isSelected ? ' selected' : ''
      }${isHighlighted ? ' highlighted' : ''}`}
      data-session-key={sessionKeyFor(
        session.provider,
        session.projectId,
        session.id,
      )}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={onContext}
      title={session.title}
    >
      <ProviderIcon provider={session.provider} size={14} />
      <span className="session-title">
        {session.title}
        {session.preview && session.preview !== session.title && (
          <span className="session-preview"> {session.preview}</span>
        )}
      </span>
      <SessionStatus
        session={session}
        isActive={isActive}
        isRunning={isRunning}
        isWaiting={isWaiting}
      />
    </div>
  )
}

/** A pinned session, surfaced at the sidebar root with its project name
 *  prefixed so it reads unambiguously out of its folder context. */
function PinnedRow({
  session,
  projectName,
  isActive,
  isRunning,
  isWaiting,
  onSelect,
  onContext,
}: {
  session: Session
  projectName: string
  isActive: boolean
  isRunning: boolean
  isWaiting: boolean
  onSelect(e: React.MouseEvent): void
  onContext(e: React.MouseEvent): void
}) {
  return (
    <div
      className={`session-row pinned-row${isActive ? ' active' : ''}`}
      onClick={onSelect}
      onContextMenu={onContext}
      title={`${projectName} · ${session.title}`}
    >
      <ProviderIcon provider={session.provider} size={14} />
      <span className="session-title">
        <span className="pinned-project">{projectName} · </span>
        {session.title}
      </span>
      <SessionStatus
        session={session}
        isActive={isActive}
        isRunning={isRunning}
        isWaiting={isWaiting}
      />
    </div>
  )
}

/** A freshly-started session that isn't persisted yet (no session id on disk).
 *  Surfaced from its live pane so it's reachable in the sidebar from the moment
 *  it's created — before the user types anything — and survives clicking away to
 *  another session. Replaced by a normal SessionRow once its provider writes the
 *  session and reconciliation links the id. */
function LivePaneRow({
  pane,
  isActive,
  isRunning,
  isWaiting,
  onSelect,
  onContext,
}: {
  pane: LivePane
  isActive: boolean
  isRunning: boolean
  isWaiting: boolean
  onSelect(): void
  onContext(e: React.MouseEvent): void
}) {
  return (
    <div
      className={`session-row${isActive ? ' active' : ''}`}
      onClick={onSelect}
      onContextMenu={onContext}
      title={`${providerLabel(pane.provider)} · new session`}
    >
      <ProviderIcon provider={pane.provider} size={14} />
      <span className="session-title">
        {providerLabel(pane.provider)}
        <span className="session-preview"> New session</span>
      </span>
      {isWaiting ? (
        <span
          className="waiting-dot"
          title="Waiting for your input"
          aria-label="Waiting for your input"
        />
      ) : isRunning ? (
        <span className="running-dot" title="Running" aria-label="Running" />
      ) : (
        <span className="session-time">{relativeTime(pane.startedAt)}</span>
      )}
    </div>
  )
}
