// One-time localStorage migrations.
//
// The app was renamed shellmux -> shellsight. Persisted UI state (e.g. the
// explorer expand/collapse tree) is keyed under the app name, so profiles
// carried over from the old build keep their data under the old `shellmux:`
// prefix and the rebranded code never finds it. Rename those keys in place.

const PREFIX_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['shellmux:', 'shellsight:'],
  ['ShellMux:', 'ShellSight:'],
]

const MIGRATED_FLAG = 'shellsight:migrated:shellmux-prefix'

export function migrateLocalStorageKeys(store: Storage = window.localStorage): void {
  try {
    if (store.getItem(MIGRATED_FLAG)) return

    // Snapshot keys first: we mutate the store while iterating.
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key) keys.push(key)
    }

    for (const oldKey of keys) {
      const mapping = PREFIX_MIGRATIONS.find(([from]) => oldKey.startsWith(from))
      if (!mapping) continue
      const [from, to] = mapping
      const newKey = to + oldKey.slice(from.length)

      const value = store.getItem(oldKey)
      if (value === null) continue
      // Don't clobber state the rebranded build has already written.
      if (store.getItem(newKey) === null) store.setItem(newKey, value)
      store.removeItem(oldKey)
    }

    store.setItem(MIGRATED_FLAG, '1')
  } catch {
    // localStorage may be unavailable (private mode, etc.). Migration is
    // best-effort; never block app startup on it.
  }
}
