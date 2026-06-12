/** Compact relative-time formatter — "4h", "3d", "1w", "2mo", "1y". */
export function relativeTime(ms: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - ms)
  const sec = diff / 1000
  if (sec < 60) return 'now'
  const min = sec / 60
  if (min < 60) return `${Math.round(min)}m`
  const hr = min / 60
  if (hr < 24) return `${Math.round(hr)}h`
  const day = hr / 24
  if (day < 7) return `${Math.round(day)}d`
  if (day < 30) return `${Math.round(day / 7)}w`
  if (day < 365) return `${Math.round(day / 30)}mo`
  return `${Math.round(day / 365)}y`
}
