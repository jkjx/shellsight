/**
 * Whether a provider session id is safe to interpolate into a filesystem path.
 *
 * Real Claude/Codex/OpenCode session ids are UUIDs or rollout filenames —
 * `[A-Za-z0-9._-]`. We reject anything else (slashes, `..`, null bytes, empty)
 * so a malformed or hostile id can never escape its directory in path
 * construction (e.g. `deleteSession`). Defense-in-depth: the renderer is
 * trusted today, but path building from an id should never be exploitable.
 */
export function isSafeSessionId(id: string): boolean {
  if (!id || id === '.' || id === '..') return false
  if (id.length > 256) return false
  return /^[A-Za-z0-9._-]+$/.test(id)
}
