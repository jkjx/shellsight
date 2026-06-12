import { constants, promises as fs } from 'node:fs'
import { join } from 'node:path'

/**
 * Resolve an executable the way the shell would: if it contains a slash, treat
 * it as a path; otherwise search each PATH entry for an executable file. Returns
 * the absolute path if found, else null. Mirrors enough of `which(1)` for our
 * "is this CLI installed?" check.
 */
export async function resolveOnPath(
  binary: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  if (!binary) return null
  if (binary.includes('/')) {
    return (await isExecutable(binary)) ? binary : null
  }
  const dirs = (env.PATH ?? '').split(':').filter(Boolean)
  for (const dir of dirs) {
    const candidate = join(dir, binary)
    if (await isExecutable(candidate)) return candidate
  }
  return null
}

async function isExecutable(p: string): Promise<boolean> {
  try {
    await fs.access(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}
