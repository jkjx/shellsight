import type { Session } from '@shared/types'
import type { ContextMenuItem } from '../components/ContextMenu'

/** Everything the single-session context menu can do. */
export interface SessionMenuActions {
  canDelete: boolean
  /** Set when this Claude session is running as a background session. */
  isBackground: boolean
  toggleRead(unread: boolean): void
  togglePinned(): void
  toggleArchived(): void
  rename(): void
  revealInFinder(): void
  fork(): void
  stopBackground(): void
  moveToJunk(): void
}

/** Right-click menu for one sidebar session (the multi-select menu is separate). */
export function sessionMenuItems(
  session: Session,
  actions: SessionMenuActions,
): ContextMenuItem[] {
  const unread = session.updatedAt > (session.readAt ?? 0)
  const items: ContextMenuItem[] = [
    {
      label: unread ? 'Mark as read' : 'Mark as unread',
      onSelect: () => actions.toggleRead(unread),
    },
    {
      label: session.pinned ? 'Unpin session' : 'Pin session',
      onSelect: actions.togglePinned,
    },
    {
      label: session.archived ? 'Unarchive session' : 'Archive session',
      onSelect: actions.toggleArchived,
    },
    { label: 'Rename session', onSelect: actions.rename },
  ]
  if (session.provider === 'shell') {
    items.push({ label: 'Reveal in Finder', onSelect: actions.revealInFinder })
  }
  if (session.provider === 'claude') {
    items.push({ label: 'Fork session', onSelect: actions.fork })
    if (actions.isBackground) {
      items.push({
        label: 'Stop background session',
        onSelect: actions.stopBackground,
      })
    }
  }
  items.push({
    label: 'Move to Junk',
    danger: true,
    disabled: !actions.canDelete,
    onSelect: actions.moveToJunk,
  })
  return items
}
