/**
 * Compute the inclusive range of keys between an anchor and a target,
 * in the list's natural order. Used for Shift+click range selection.
 *
 * Returns an empty array if either key is absent from `orderedKeys`.
 * The range is order-independent: clicking above or below the anchor both
 * select the span between them.
 */
export function rangeKeys(
  orderedKeys: string[],
  anchorKey: string,
  targetKey: string,
): string[] {
  const a = orderedKeys.indexOf(anchorKey)
  const b = orderedKeys.indexOf(targetKey)
  if (a < 0 || b < 0) return []
  const [lo, hi] = a < b ? [a, b] : [b, a]
  return orderedKeys.slice(lo, hi + 1)
}
