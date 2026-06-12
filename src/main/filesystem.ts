import { promises as fs } from 'node:fs'
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import type { ProjectDirectoryListing } from '../shared/types.js'

const MAX_ENTRIES = 2500

function projectPath(rootPath: string, relativePath = ''): string {
  if (isAbsolute(relativePath))
    throw new Error('Path must be relative to the project')
  const root = resolve(rootPath)
  const target = resolve(root, relativePath)
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error('Path must stay within the project')
  }
  return target
}

export async function listProjectDirectory(
  rootPath: string,
  relativePath = '',
): Promise<ProjectDirectoryListing> {
  const target = projectPath(rootPath, relativePath)
  const [realRoot, realTarget] = await Promise.all([
    fs.realpath(resolve(rootPath)),
    fs.realpath(target),
  ])
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
    throw new Error('Path must stay within the project')
  }
  const stat = await fs.stat(target)
  if (!stat.isDirectory()) throw new Error('Path is not a directory')

  const all = await fs.readdir(target, { withFileTypes: true })
  const truncated = all.length > MAX_ENTRIES
  const entries = all
    .map((entry) => {
      const entryPath = relative(resolve(rootPath), resolve(target, entry.name))
      return {
        name: entry.name,
        relativePath: entryPath,
        kind: entry.isSymbolicLink()
          ? ('symlink' as const)
          : entry.isDirectory()
            ? ('directory' as const)
            : ('file' as const),
      }
    })
    .sort((a, b) => {
      if (a.kind === 'directory' && b.kind !== 'directory') return -1
      if (a.kind !== 'directory' && b.kind === 'directory') return 1
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })
    .slice(0, MAX_ENTRIES)

  return { relativePath, entries, truncated }
}

export function resolveProjectItem(rootPath: string, relativePath = ''): string {
  return projectPath(rootPath, relativePath)
}

// Directories never worth walking when locating a file the user clicked — large
// and almost never the intended target. Keeps the search bounded and fast.
const SEARCH_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'out',
  'build',
  '.next',
  '.open-next',
  '.turbo',
  '.svelte-kit',
  'coverage',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.idea',
  '.gradle',
  'target',
  'vendor',
])
const SEARCH_MAX_ENTRIES = 40000

/**
 * Locate a file or directory inside a project given a token printed in the
 * terminal — which may be a bare filename (`FINDINGS.md`), a path relative to
 * a subdirectory (`2026-06-04/notes.md`), or a project-relative path
 * (`docs/notes.md`). Walks the project breadth-first (so shallower matches win)
 * skipping heavy directories, and ranks candidates: an exact relative-path
 * match beats a path-suffix match, which beats a bare basename match. Returns
 * the absolute path of the best match, or null if nothing matches. Bounded so a
 * giant repo can't hang the click.
 */
export async function findProjectFile(
  rootPath: string,
  token: string,
): Promise<string | null> {
  const root = resolve(rootPath)
  const needle = token.replace(/^\.\//, '').replace(/\/+$/, '')
  if (!needle || needle.includes('\0')) return null
  const needleBase = basename(needle)
  const suffix = `${sep}${needle.split('/').join(sep)}`

  interface Match {
    abs: string
    score: number
    depth: number
    length: number
  }
  // Held in an object so it isn't narrowed to `null` by control-flow analysis —
  // the only assignment happens inside the `consider` closure, which TS can't
  // see from the outer loop.
  const winner: { match: Match | null } = { match: null }
  const consider = (abs: string, depth: number) => {
    const rel = relative(root, abs)
    let score = 0
    if (rel === needle) score = 3
    else if (rel.endsWith(suffix)) score = 2
    else if (basename(rel) === needleBase) score = 1
    if (score === 0) return
    const length = rel.length
    const current = winner.match
    if (
      !current ||
      score > current.score ||
      (score === current.score && depth < current.depth) ||
      (score === current.score &&
        depth === current.depth &&
        length < current.length)
    ) {
      winner.match = { abs, score, depth, length }
    }
  }

  let scanned = 0
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  while (queue.length > 0) {
    if (winner.match?.score === 3) break
    const { dir, depth } = queue.shift()!
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (scanned++ > SEARCH_MAX_ENTRIES) return winner.match?.abs ?? null
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SEARCH_IGNORED_DIRS.has(entry.name)) continue
        consider(abs, depth)
        queue.push({ dir: abs, depth: depth + 1 })
      } else if (entry.isFile()) {
        consider(abs, depth)
      }
    }
  }
  return winner.match?.abs ?? null
}

async function existingProjectItem(
  rootPath: string,
  relativePath = '',
  allowRoot = true,
): Promise<string> {
  if (!allowRoot && !relativePath) throw new Error('Cannot modify the project root')
  const root = resolve(rootPath)
  const target = projectPath(root, relativePath)
  const [realRoot, realTarget] = await Promise.all([
    fs.realpath(root),
    fs.realpath(target),
  ])
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
    throw new Error('Path must stay within the project')
  }
  return target
}

async function existingProjectDirectory(
  rootPath: string,
  relativePath = '',
): Promise<string> {
  const target = await existingProjectItem(rootPath, relativePath)
  if (!(await fs.stat(target)).isDirectory())
    throw new Error('Target is not a directory')
  return target
}

function validItemName(name: string): string {
  const trimmed = name.trim()
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\0')
  ) {
    throw new Error('Enter a valid file or folder name')
  }
  return trimmed
}

async function assertAvailable(path: string): Promise<void> {
  try {
    await fs.access(path)
    throw new Error('An item with that name already exists')
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

export async function resolveExistingProjectItem(
  rootPath: string,
  relativePath = '',
  allowRoot = true,
): Promise<string> {
  return existingProjectItem(rootPath, relativePath, allowRoot)
}

export async function createProjectItem(
  rootPath: string,
  targetDirectoryRelativePath: string,
  name: string,
  kind: 'file' | 'directory',
): Promise<string> {
  const root = resolve(rootPath)
  const targetDirectory = await existingProjectDirectory(
    root,
    targetDirectoryRelativePath,
  )
  const destination = projectPath(
    root,
    relative(root, join(targetDirectory, validItemName(name))),
  )
  await assertAvailable(destination)
  if (kind === 'directory') await fs.mkdir(destination)
  else await fs.writeFile(destination, '', { flag: 'wx' })
  return relative(root, destination)
}

export async function renameProjectItem(
  rootPath: string,
  sourceRelativePath: string,
  name: string,
): Promise<string> {
  const root = resolve(rootPath)
  const source = await existingProjectItem(root, sourceRelativePath, false)
  const destination = projectPath(
    root,
    relative(root, join(dirname(source), validItemName(name))),
  )
  if (destination === source) return sourceRelativePath
  await assertAvailable(destination)
  await fs.rename(source, destination)
  return relative(root, destination)
}

async function nextCopyDestination(source: string): Promise<string> {
  const stat = await fs.stat(source)
  const originalName = basename(source)
  const extension = stat.isDirectory() ? '' : extname(originalName)
  const stem = extension ? originalName.slice(0, -extension.length) : originalName
  for (let copy = 1; ; copy += 1) {
    const suffix = copy === 1 ? ' copy' : ` copy ${copy}`
    const destination = join(dirname(source), `${stem}${suffix}${extension}`)
    try {
      await fs.access(destination)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return destination
      throw err
    }
  }
}

export async function duplicateProjectItems(
  rootPath: string,
  sourceRelativePaths: string[],
  targetDirectoryRelativePath?: string,
): Promise<string[]> {
  const root = resolve(rootPath)
  const targetDirectory =
    targetDirectoryRelativePath === undefined
      ? null
      : await existingProjectDirectory(root, targetDirectoryRelativePath)
  const duplicates: string[] = []
  for (const sourceRelativePath of sourceRelativePaths) {
    const source = await existingProjectItem(root, sourceRelativePath, false)
    if (targetDirectory) {
      const stat = await fs.stat(source)
      if (stat.isDirectory()) {
        const [realSource, realTargetDirectory] = await Promise.all([
          fs.realpath(source),
          fs.realpath(targetDirectory),
        ])
        if (
          realTargetDirectory === realSource ||
          realTargetDirectory.startsWith(`${realSource}${sep}`)
        ) {
          throw new Error('Cannot duplicate a folder into itself')
        }
      }
    }
    const desiredDestination = targetDirectory
      ? join(targetDirectory, basename(source))
      : source
    let destination = desiredDestination
    try {
      await fs.access(desiredDestination)
      destination = await nextCopyDestination(desiredDestination)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    await fs.cp(source, destination, {
      errorOnExist: true,
      force: false,
      recursive: true,
    })
    duplicates.push(relative(root, destination))
  }
  return duplicates
}

/**
 * Copy items from anywhere on disk (e.g. files dragged in from Finder) into a
 * project directory. Sources are absolute paths; the destination is validated
 * to stay within the project. Name collisions get a " copy" suffix rather than
 * overwriting, matching duplicateProjectItems.
 */
export async function importExternalItems(
  rootPath: string,
  sourceAbsolutePaths: string[],
  targetDirectoryRelativePath = '',
): Promise<string[]> {
  const root = resolve(rootPath)
  const targetDirectory = await existingProjectDirectory(
    root,
    targetDirectoryRelativePath,
  )
  const imported: string[] = []
  for (const sourceAbsolutePath of sourceAbsolutePaths) {
    if (!isAbsolute(sourceAbsolutePath)) {
      throw new Error('Source path must be absolute')
    }
    const source = resolve(sourceAbsolutePath)
    // realpath throws ENOENT for a missing source, surfacing a clear error.
    const realSource = await fs.realpath(source)
    if ((await fs.stat(source)).isDirectory()) {
      const realTargetDirectory = await fs.realpath(targetDirectory)
      if (
        realTargetDirectory === realSource ||
        realTargetDirectory.startsWith(`${realSource}${sep}`)
      ) {
        throw new Error('Cannot copy a folder into itself')
      }
    }
    const desiredDestination = join(targetDirectory, basename(source))
    let destination = desiredDestination
    try {
      await fs.access(desiredDestination)
      destination = await nextCopyDestination(desiredDestination)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    await fs.cp(source, destination, {
      errorOnExist: true,
      force: false,
      recursive: true,
    })
    imported.push(relative(root, destination))
  }
  return imported
}

export async function moveProjectItem(
  rootPath: string,
  sourceRelativePath: string,
  targetDirectoryRelativePath = '',
): Promise<void> {
  await moveProjectItems(rootPath, [sourceRelativePath], targetDirectoryRelativePath)
}

async function planProjectMove(
  rootPath: string,
  sourceRelativePath: string,
  targetDirectoryRelativePath = '',
): Promise<{ source: string; destination: string } | null> {
  if (!sourceRelativePath) throw new Error('Cannot move the project root')
  const root = resolve(rootPath)
  const source = projectPath(root, sourceRelativePath)
  const targetDirectory = projectPath(root, targetDirectoryRelativePath)
  const [realRoot, realSource, realTargetDirectory] = await Promise.all([
    fs.realpath(root),
    fs.realpath(source),
    fs.realpath(targetDirectory),
  ])
  for (const item of [realSource, realTargetDirectory]) {
    if (item !== realRoot && !item.startsWith(`${realRoot}${sep}`)) {
      throw new Error('Path must stay within the project')
    }
  }
  if (!(await fs.stat(targetDirectory)).isDirectory()) {
    throw new Error('Drop target is not a directory')
  }
  if (realTargetDirectory === realSource) return null
  if (realTargetDirectory.startsWith(`${realSource}${sep}`)) {
    throw new Error('Cannot move a folder into itself')
  }
  const destination = resolve(targetDirectory, basename(source))
  if (destination === source) return null
  try {
    await fs.access(destination)
    throw new Error('An item with that name already exists')
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  return { source, destination }
}

export async function moveProjectItems(
  rootPath: string,
  sourceRelativePaths: string[],
  targetDirectoryRelativePath = '',
): Promise<void> {
  const moves: { source: string; destination: string }[] = []
  for (const sourceRelativePath of sourceRelativePaths) {
    const move = await planProjectMove(
      rootPath,
      sourceRelativePath,
      targetDirectoryRelativePath,
    )
    if (move) moves.push(move)
  }
  const destinations = new Set<string>()
  for (const move of moves) {
    if (destinations.has(move.destination)) {
      throw new Error('Multiple items would move to the same destination')
    }
    destinations.add(move.destination)
  }
  for (const { source, destination } of moves) {
    await fs.rename(source, destination)
  }
}
