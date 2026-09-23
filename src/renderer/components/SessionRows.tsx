import { useEffect, useRef } from 'react'
import type { LivePane, Session } from '@shared/types'
import { useBackgroundSessions } from '../hooks/useClaudeBackgroundSessions'
import { sessionKeyFor } from '../util/paneKeys'
import { sessionStatusKind } from '../util/session-status'
import { relativeTime } from '../util/time'
import { ProviderIcon, providerLabel } from './ProviderIcon'

// Sidebar session rows: persisted sessions, pinned sessions, and live panes
// for sessions that haven't been written to disk yet.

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
  const backgroundSessions = useBackgroundSessions()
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
  if (!isActive) {
    const background =
      session.provider === 'claude' ? backgroundSessions.get(session.id) : undefined
    if (background) {
      const busy = background.status === 'busy'
      const label = busy
        ? 'Running in the background'
        : 'Open in the background — click to attach'
      return (
        <span
          className={`background-badge${busy ? ' busy' : ''}`}
          title={label}
          aria-label={label}
        >
          BG
        </span>
      )
    }
  }
  if (status === 'unread')
    return <span className="unread-dot" title="Unread" aria-label="Unread" />
  return <span className="session-time">{relativeTime(session.updatedAt)}</span>
}

export function SessionRow({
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
export function PinnedRow({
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
export function LivePaneRow({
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
