/** Pure navigation math for the sidebar's keyboard cursor.
 *
 *  The sidebar keeps a "cursor" (the keyboard highlight) that is distinct from
 *  the open/active session. Clicking a row seeds the cursor onto it; Up/Down
 *  step the cursor through the flat list of navigable rows; Enter opens it.
 *
 *  Returns the index the cursor should move to, clamped to the list. When no
 *  cursor is set yet (arrowing without a prior click), it seeds onto the active
 *  row if there is one, otherwise the first row. Returns -1 for an empty list.
 */
export function nextNavIndex(
  key: 'ArrowDown' | 'ArrowUp',
  cursorIndex: number,
  activeIndex: number,
  length: number,
): number {
  if (length === 0) return -1
  if (cursorIndex < 0) return activeIndex >= 0 ? activeIndex : 0
  return key === 'ArrowDown'
    ? Math.min(cursorIndex + 1, length - 1)
    : Math.max(cursorIndex - 1, 0)
}
