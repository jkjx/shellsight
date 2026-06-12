const SHELL_SAFE_PATH = /^[a-zA-Z0-9_./~@%+=:,\\-]+$/

/** MIME type used for drags originating in the in-app file explorer. */
export const EXPLORER_DRAG_TYPE = 'application/x-shellsight-project-items'

/**
 * Parse the project-relative paths carried by an in-app explorer drag.
 * Returns [] when the payload isn't the JSON array we write at dragstart.
 */
export function parseExplorerDragPaths(data: string): string[] {
  try {
    const paths = JSON.parse(data) as unknown
    if (Array.isArray(paths) && paths.every((path) => typeof path === 'string'))
      return paths as string[]
  } catch {
    // Not our JSON payload — caller can fall back to text/plain.
  }
  return []
}

/** Join a project-relative path onto the project root (POSIX). */
export function resolveProjectPath(
  projectPath: string,
  relativePath: string,
): string {
  const base = projectPath.replace(/\/+$/, '')
  const rel = relativePath.replace(/^\/+/, '')
  return rel ? `${base}/${rel}` : base
}

export function quoteDroppedPath(path: string): string {
  if (SHELL_SAFE_PATH.test(path)) return path
  return `'${path.replaceAll("'", "'\\''")}'`
}

export function formatDroppedPaths(paths: string[]): string {
  return paths.filter(Boolean).map(quoteDroppedPath).join(' ')
}
