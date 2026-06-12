import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CustomProvider, Provider, Session, Settings } from '../shared/types.js'
import { DEFAULT_SETTINGS } from '../shared/types.js'
import { snapZoom } from '../shared/zoom.js'
import {
  SHELLSIGHT_DIR,
  SHELLSIGHT_PROJECTS_FILE,
  SHELLSIGHT_PROVIDERS_FILE,
  SHELLSIGHT_SESSIONS_DIR,
  SHELLSIGHT_SETTINGS_FILE,
  SHELLSIGHT_WORKSPACE_FILE,
} from './paths.js'

/**
 * Pre-rename data dirs, newest name first. The app has been renamed twice
 * (lantern -> shellmux -> shellsight); each old name has its own ~/.<name>
 * dir holding projects, sessions, settings, and schedules. Migrated to
 * SHELLSIGHT_DIR on first launch (see below).
 */
const LEGACY_DIRS = [join(homedir(), '.shellmux'), join(homedir(), '.lantern')]

/**
 * One-time migration: when ShellSight starts and its data dir doesn't exist
 * yet but a previous-name dir does, move the most recent one across so the
 * user keeps their projects, settings, and schedules. Best-effort — any
 * failure just falls through to a fresh dir.
 */
async function migrateLegacyDir(): Promise<void> {
  try {
    await fs.access(SHELLSIGHT_DIR)
    return // new dir already exists — nothing to migrate
  } catch {
    /* not there yet */
  }
  for (const legacyDir of LEGACY_DIRS) {
    try {
      await fs.access(legacyDir)
    } catch {
      continue // this old name isn't present — try the next
    }
    try {
      await fs.rename(legacyDir, SHELLSIGHT_DIR)
    } catch {
      /* cross-device or perms — leave legacy in place, start fresh */
    }
    return // migrated (or gave up on) the newest legacy dir; don't fall back to older ones
  }
}

export interface ProjectMeta {
  name?: string
  archived?: boolean
  addedAt: number
  /** User-defined sort order; lower comes first. Undefined falls back to lastActivity. */
  order?: number
  /** Whether the project node is expanded in the sidebar. */
  expanded?: boolean
}

export interface ProjectsFile {
  projects: Record<string, ProjectMeta>
}

export interface SessionMeta {
  archived?: boolean
  customTitle?: string
  /** Unix ms — when the user last viewed this session (see Session.readAt). */
  readAt?: number
  /** Whether the user pinned this session (see Session.pinned). */
  pinned?: boolean
  /** Unix ms — when the session was moved to Junk. */
  trashedAt?: number
  /** Snapshot used to render Junk without scanning normal provider lists. */
  trashedProjectId?: string
  trashedTitle?: string
  trashedPreview?: string
}

interface ShellSessionFile {
  id: string
  projectId: string
  title: string
  archived?: boolean
  createdAt: number
  updatedAt: number
  readAt?: number
  /** Whether the current title was set automatically from shell activity.
   *  `false` means the user renamed it — never auto-retitle again. Undefined
   *  on legacy sessions; treated as "auto only if still the default title". */
  autoTitled?: boolean
  /** Whether the user pinned this session (see Session.pinned). */
  pinned?: boolean
  /** Unix ms — when the session was moved to Junk. */
  trashedAt?: number
}

/** Title a freshly-created shell session carries until it's named. */
const SHELL_DEFAULT_TITLE = 'Shell'

interface WorkspaceFile {
  panes: {
    provider: Provider
    projectPath: string
    sessionId?: string
    active?: boolean
  }[]
}

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
}

/** Create every ShellSight directory up front so chokidar can watch them. */
export async function ensureShellSightDirs(): Promise<void> {
  await migrateLegacyDir()
  await ensureDir(SHELLSIGHT_DIR)
  await ensureDir(SHELLSIGHT_SESSIONS_DIR)
  // Touch projects.json and settings.json so they exist for watchers.
  for (const f of [SHELLSIGHT_PROJECTS_FILE, SHELLSIGHT_SETTINGS_FILE]) {
    try {
      await fs.access(f)
    } catch {
      if (f === SHELLSIGHT_PROJECTS_FILE) {
        await writeJsonAtomic(f, { projects: {} })
      } else {
        await writeJsonAtomic(f, DEFAULT_SETTINGS)
      }
    }
  }
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const text = await fs.readFile(file, 'utf8')
    return JSON.parse(text) as T
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    if (err instanceof SyntaxError) {
      console.warn(`[store] ignoring malformed JSON in ${file}: ${err.message}`)
      return fallback
    }
    throw err
  }
}

async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await ensureDir(dirname(file))
  // randomUUID (not just pid+Date.now()) keeps the temp name unique even when
  // two writes to the same file land in the same millisecond — otherwise both
  // produce the same temp path and the second rename fails with ENOENT after
  // the first has already moved it away.
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tmp, file)
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

const jsonWriteChains = new Map<string, Promise<void>>()

async function queueJsonWrite<T>(file: string, write: () => Promise<T>): Promise<T> {
  const previous = jsonWriteChains.get(file) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(write)
  const tail = next.then(
    () => undefined,
    () => undefined,
  )
  jsonWriteChains.set(file, tail)
  try {
    return await next
  } finally {
    if (jsonWriteChains.get(file) === tail) jsonWriteChains.delete(file)
  }
}

function sanitizeSvg(svg: string | undefined): string | undefined {
  if (!svg) return undefined
  const trimmed = svg.trim()
  if (!trimmed.startsWith('<svg') || trimmed.length > 12_000) return undefined
  // Custom marks are rendered as data-URL images, but keep the accepted SVG
  // subset deliberately inert as a second line of defense.
  if (
    /<(?:script|style|foreignObject|iframe|object|embed)\b/i.test(trimmed) ||
    /\son[a-z]+\s*=/i.test(trimmed) ||
    /\s(?:href|xlink:href)\s*=/i.test(trimmed) ||
    /(?:javascript|data)\s*:/i.test(trimmed) ||
    /url\s*\(/i.test(trimmed)
  ) {
    return undefined
  }
  return trimmed
}

function providerString(
  value: unknown,
  key: string,
  max: number,
  required = false,
): string | undefined {
  if (value == null) {
    if (required) throw new Error(`${key} is required`)
    return undefined
  }
  if (typeof value !== 'string') throw new Error(`${key} must be a string`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new Error(`${key} is required`)
  if (trimmed.length > max)
    throw new Error(`${key} must be at most ${max} characters`)
  return trimmed || undefined
}

function sanitizeIconColor(value: unknown): string | undefined {
  if (value == null) return undefined
  if (typeof value !== 'string') return undefined
  const color = value.trim()
  if (!color || color.length > 32) return undefined
  // Keep custom provider colors to simple CSS color tokens that cannot embed
  // image URLs or other side-effecting CSS functions.
  if (
    /^#[0-9a-f]{3,8}$/i.test(color) ||
    /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i.test(color)
  ) {
    return color
  }
  return undefined
}

export function normalizeProviderId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

// ---- Projects ----------------------------------------------------------

export async function loadProjects(): Promise<ProjectsFile> {
  return readJson<ProjectsFile>(SHELLSIGHT_PROJECTS_FILE, { projects: {} })
}

export async function saveProjects(data: ProjectsFile): Promise<void> {
  await writeJsonAtomic(SHELLSIGHT_PROJECTS_FILE, data)
}

export function nextProjectOrder(data: ProjectsFile): number {
  const orders = Object.values(data.projects)
    .map((project) => project.order)
    .filter((order): order is number => typeof order === 'number')
  return Math.min(0, ...orders) - 1
}

export async function addProjectMeta(path: string): Promise<void> {
  await queueJsonWrite(SHELLSIGHT_PROJECTS_FILE, async () => {
    const data = await loadProjects()
    if (data.projects[path]) {
      data.projects[path] = {
        ...data.projects[path],
        archived: false,
        order: nextProjectOrder(data),
      }
    } else {
      data.projects[path] = {
        addedAt: Date.now(),
        order: nextProjectOrder(data),
      }
    }
    await saveProjects(data)
  })
}

export async function patchProject(
  path: string,
  patch: Partial<ProjectMeta>,
): Promise<void> {
  await queueJsonWrite(SHELLSIGHT_PROJECTS_FILE, async () => {
    const data = await loadProjects()
    const existing = data.projects[path] ?? { addedAt: Date.now() }
    data.projects[path] = { ...existing, ...patch }
    await saveProjects(data)
  })
}

export async function removeProjectMeta(path: string): Promise<void> {
  await queueJsonWrite(SHELLSIGHT_PROJECTS_FILE, async () => {
    const data = await loadProjects()
    delete data.projects[path]
    await saveProjects(data)
  })
}

/** Assign sequential order values to the given project paths, in array order. */
export async function reorderProjects(orderedPaths: string[]): Promise<void> {
  await queueJsonWrite(SHELLSIGHT_PROJECTS_FILE, async () => {
    const data = await loadProjects()
    orderedPaths.forEach((p, i) => {
      const existing = data.projects[p] ?? { addedAt: Date.now() }
      data.projects[p] = { ...existing, order: i }
    })
    await saveProjects(data)
  })
}

// ---- Session metadata (keyed by provider+id to avoid UUID collisions) --

function sessionMetaFile(provider: Provider, sessionId: string): string {
  return join(SHELLSIGHT_SESSIONS_DIR, `${provider}__${sessionId}.json`)
}

export async function loadSessionMeta(
  provider: Provider,
  sessionId: string,
): Promise<SessionMeta> {
  return readJson<SessionMeta>(sessionMetaFile(provider, sessionId), {})
}

export async function saveSessionMeta(
  provider: Provider,
  sessionId: string,
  patch: Partial<SessionMeta>,
): Promise<void> {
  const file = sessionMetaFile(provider, sessionId)
  await queueJsonWrite(file, async () => {
    const existing = await loadSessionMeta(provider, sessionId)
    await writeJsonAtomic(file, {
      ...existing,
      ...patch,
    })
  })
}

/** Remove a session's meta file outright (after a hard delete, nothing in it
 *  is meaningful anymore — leaving a stub would accumulate forever). */
export async function deleteSessionMeta(
  provider: Provider,
  sessionId: string,
): Promise<void> {
  const file = sessionMetaFile(provider, sessionId)
  await queueJsonWrite(file, async () => {
    await fs.rm(file, { force: true })
  })
}

export async function listSessionMetas(): Promise<
  { provider: Provider; sessionId: string; meta: SessionMeta }[]
> {
  let entries: string[]
  try {
    entries = await fs.readdir(SHELLSIGHT_SESSIONS_DIR)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }

  const metas: { provider: Provider; sessionId: string; meta: SessionMeta }[] = []
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    const sep = entry.indexOf('__')
    if (sep <= 0) continue
    const provider = entry.slice(0, sep)
    const sessionId = entry.slice(sep + 2, -'.json'.length)
    if (!provider || !sessionId) continue
    try {
      metas.push({
        provider,
        sessionId,
        meta: await readJson<SessionMeta>(join(SHELLSIGHT_SESSIONS_DIR, entry), {}),
      })
    } catch {
      /* ignore malformed metadata */
    }
  }
  return metas
}

// ---- ShellSight-owned shell sessions --------------------------------------

function shellSessionFile(sessionId: string): string {
  return sessionMetaFile('shell', sessionId)
}

const shellSessionWriteChains = new Map<string, Promise<void>>()

async function queueShellSessionWrite(
  sessionId: string,
  write: () => Promise<void>,
): Promise<void> {
  const previous = shellSessionWriteChains.get(sessionId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(write)
  shellSessionWriteChains.set(sessionId, next)
  try {
    await next
  } finally {
    if (shellSessionWriteChains.get(sessionId) === next) {
      shellSessionWriteChains.delete(sessionId)
    }
  }
}

function shellSessionFromFile(data: ShellSessionFile): Session {
  return {
    id: data.id,
    provider: 'shell',
    projectId: data.projectId,
    title: data.title,
    preview: data.title,
    archived: data.archived ?? false,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    readAt: data.readAt,
    pinned: data.pinned,
    trashedAt: data.trashedAt,
  }
}

export async function createShellSession(projectId: string): Promise<Session> {
  const now = Date.now()
  const data: ShellSessionFile = {
    id: randomUUID(),
    projectId,
    title: SHELL_DEFAULT_TITLE,
    createdAt: now,
    updatedAt: now,
  }
  await writeJsonAtomic(shellSessionFile(data.id), data)
  return shellSessionFromFile(data)
}

export async function listShellSessions(projectId?: string): Promise<Session[]> {
  let entries: string[]
  try {
    entries = await fs.readdir(SHELLSIGHT_SESSIONS_DIR)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }

  const sessions: Session[] = []
  for (const entry of entries) {
    if (!entry.startsWith('shell__') || !entry.endsWith('.json')) continue
    try {
      const data = await readJson<ShellSessionFile | null>(
        join(SHELLSIGHT_SESSIONS_DIR, entry),
        null,
      )
      if (!data || !data.id || !data.projectId) continue
      if (projectId && data.projectId !== projectId) continue
      sessions.push(shellSessionFromFile(data))
    } catch {
      /* ignore malformed shell session files */
    }
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  return sessions
}

export async function patchShellSession(
  sessionId: string,
  patch: Partial<
    Pick<
      ShellSessionFile,
      'archived' | 'title' | 'updatedAt' | 'readAt' | 'autoTitled' | 'pinned'
    >
  >,
): Promise<void> {
  await queueShellSessionWrite(sessionId, async () => {
    const existing = await readJson<ShellSessionFile | null>(
      shellSessionFile(sessionId),
      null,
    )
    if (!existing) return
    await writeJsonAtomic(shellSessionFile(sessionId), {
      ...existing,
      ...patch,
    })
  })
}

/**
 * Set a shell session's title automatically from observed activity.
 *
 * Respects the user: a session the user renamed (`autoTitled === false`) is
 * never touched, and a legacy session that already has a non-default title is
 * left alone too (we can't tell an old manual title from an old auto one, so
 * we err toward not clobbering it). Once a session has been auto-titled, it
 * keeps tracking activity until the user renames it. Does not bump
 * `updatedAt` — retitling isn't new activity and shouldn't mark the session
 * unread while the user is watching it.
 */
export async function autoTitleShellSession(
  sessionId: string,
  title: string,
): Promise<void> {
  await queueShellSessionWrite(sessionId, async () => {
    const existing = await readJson<ShellSessionFile | null>(
      shellSessionFile(sessionId),
      null,
    )
    if (!existing) return
    if (existing.autoTitled === false) return // user-named — leave it
    if (existing.autoTitled !== true && existing.title !== SHELL_DEFAULT_TITLE) {
      return // pre-existing custom title — don't overwrite
    }
    if (existing.title === title) return // no change — avoid write churn
    await writeJsonAtomic(shellSessionFile(sessionId), {
      ...existing,
      title,
      autoTitled: true,
    })
  })
}

export async function deleteShellSession(sessionId: string): Promise<void> {
  await queueShellSessionWrite(sessionId, async () => {
    await fs.rm(shellSessionFile(sessionId), { force: true })
  })
}

export async function trashShellSession(sessionId: string): Promise<void> {
  await queueShellSessionWrite(sessionId, async () => {
    const existing = await readJson<ShellSessionFile | null>(
      shellSessionFile(sessionId),
      null,
    )
    if (!existing) return
    await writeJsonAtomic(shellSessionFile(sessionId), {
      ...existing,
      trashedAt: existing.trashedAt ?? Date.now(),
      pinned: false,
    })
  })
}

export async function restoreShellSession(sessionId: string): Promise<void> {
  await queueShellSessionWrite(sessionId, async () => {
    const existing = await readJson<ShellSessionFile | null>(
      shellSessionFile(sessionId),
      null,
    )
    if (!existing) return
    const { trashedAt: _trashedAt, ...restored } = existing
    await writeJsonAtomic(shellSessionFile(sessionId), restored)
  })
}

// ---- Settings ----------------------------------------------------------

export async function loadSettings(): Promise<Settings> {
  const partial = await readJson<Partial<Settings>>(
    SHELLSIGHT_SETTINGS_FILE,
    {},
  )
  const settings = { ...DEFAULT_SETTINGS }
  if (
    typeof partial.defaultProvider === 'string' &&
    normalizeProviderId(partial.defaultProvider) === partial.defaultProvider
  )
    settings.defaultProvider = partial.defaultProvider
  if (
    Array.isArray(partial.disabledBuiltInProviders) &&
    partial.disabledBuiltInProviders.every((provider) =>
      ['claude', 'codex', 'opencode', 'kilo', 'shell'].includes(provider),
    )
  )
    settings.disabledBuiltInProviders = [...new Set(partial.disabledBuiltInProviders)]
  for (const key of [
    'customShell',
    'shellArgs',
    'claudeBin',
    'codexBin',
    'opencodeBin',
    'kiloBin',
    'claudeArgs',
    'codexArgs',
    'opencodeArgs',
    'kiloArgs',
    'terminalFont',
    'terminalTheme',
  ] as const) {
    if (typeof partial[key] === 'string') settings[key] = partial[key]
  }
  if ([0, 30, 90, 365].includes(partial.hideInactiveAfterDays ?? -1))
    settings.hideInactiveAfterDays = partial.hideInactiveAfterDays!
  if (typeof partial.showArchivedSessions === 'boolean')
    settings.showArchivedSessions = partial.showArchivedSessions
  if (['coral', 'amber', 'orange', 'violet', 'teal', 'rose'].includes(partial.accentColor ?? ''))
    settings.accentColor = partial.accentColor!
  if ([11, 12, 13, 14, 15, 16].includes(partial.terminalFontSize ?? -1))
    settings.terminalFontSize = partial.terminalFontSize!
  if (
    typeof partial.terminalScrollback === 'number' &&
    partial.terminalScrollback >= 500 &&
    partial.terminalScrollback <= 50000
  )
    settings.terminalScrollback = Math.floor(partial.terminalScrollback)
  if (
    typeof partial.inactivePaneBufferKb === 'number' &&
    partial.inactivePaneBufferKb >= 64 &&
    partial.inactivePaneBufferKb <= 10240
  )
    settings.inactivePaneBufferKb = Math.floor(partial.inactivePaneBufferKb)
  if (typeof partial.batchTerminalWrites === 'boolean')
    settings.batchTerminalWrites = partial.batchTerminalWrites
  if (typeof partial.scanInactivePanesForPrompts === 'boolean')
    settings.scanInactivePanesForPrompts = partial.scanInactivePanesForPrompts
  if (typeof partial.zoomFactor === 'number' && Number.isFinite(partial.zoomFactor))
    settings.zoomFactor = snapZoom(partial.zoomFactor)
  if (typeof partial.sidebarWidth === 'number' && partial.sidebarWidth >= 200 && partial.sidebarWidth <= 520)
    settings.sidebarWidth = partial.sidebarWidth
  if (typeof partial.sidebarCollapsed === 'boolean')
    settings.sidebarCollapsed = partial.sidebarCollapsed
  if (
    typeof partial.sidebarTintOpacity === 'number' &&
    partial.sidebarTintOpacity >= 0 &&
    partial.sidebarTintOpacity <= 1
  )
    settings.sidebarTintOpacity = partial.sidebarTintOpacity
  if (typeof partial.explorerVisible === 'boolean')
    settings.explorerVisible = partial.explorerVisible
  if (typeof partial.explorerWidth === 'number' && partial.explorerWidth >= 220 && partial.explorerWidth <= 520)
    settings.explorerWidth = partial.explorerWidth
  if (typeof partial.unreadBaseline === 'number' && partial.unreadBaseline >= 0)
    settings.unreadBaseline = partial.unreadBaseline
  if (
    typeof partial.sessionListLimit === 'number' &&
    partial.sessionListLimit >= 1 &&
    partial.sessionListLimit <= 100
  )
    settings.sessionListLimit = Math.floor(partial.sessionListLimit)
  if (typeof partial.confirmSessionDelete === 'boolean')
    settings.confirmSessionDelete = partial.confirmSessionDelete
  return settings
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  return queueJsonWrite(SHELLSIGHT_SETTINGS_FILE, async () => {
    const current = await loadSettings()
    const next: Settings = { ...current, ...patch }
    await writeJsonAtomic(SHELLSIGHT_SETTINGS_FILE, next)
    return next
  })
}

/**
 * The "unread" baseline — stamped once, the first time it's needed. Sessions
 * with no explicit readAt are treated as read up to this moment, so existing
 * sessions don't all show as unread on first launch; only activity after the
 * baseline counts. Cached in-process after the first read.
 */
let cachedUnreadBaseline: number | null = null
let unreadBaselinePromise: Promise<number> | null = null
export async function loadUnreadBaseline(): Promise<number> {
  if (cachedUnreadBaseline != null) return cachedUnreadBaseline
  if (unreadBaselinePromise) return unreadBaselinePromise
  unreadBaselinePromise = (async () => {
    const s = await loadSettings()
    if (typeof s.unreadBaseline === 'number') {
      cachedUnreadBaseline = s.unreadBaseline
    } else {
      cachedUnreadBaseline = Date.now()
      await saveSettings({ unreadBaseline: cachedUnreadBaseline })
    }
    return cachedUnreadBaseline
  })()
  try {
    return await unreadBaselinePromise
  } finally {
    unreadBaselinePromise = null
  }
}

// ---- Custom providers --------------------------------------------------

interface ProvidersFile {
  providers: CustomProvider[]
}

export async function listCustomProviders(): Promise<CustomProvider[]> {
  const data = await readJson<ProvidersFile>(SHELLSIGHT_PROVIDERS_FILE, {
    providers: [],
  })
  if (!Array.isArray(data.providers)) return []
  return data.providers
    .map((provider) => {
      try {
        return validateCustomProvider(provider)
      } catch {
        return null
      }
    })
    .filter((p): p is CustomProvider => p != null)
}

export async function saveCustomProvider(input: CustomProvider): Promise<CustomProvider> {
  const provider = validateCustomProvider(input)
  if (!provider) throw new Error('Invalid custom provider')
  if (['claude', 'codex', 'opencode', 'kilo', 'shell'].includes(provider.id)) {
    throw new Error('Custom provider id conflicts with a built-in provider')
  }
  const current = await listCustomProviders()
  const next = current.filter((p) => p.id !== provider.id)
  next.push(provider)
  next.sort((a, b) => a.label.localeCompare(b.label))
  await writeJsonAtomic(SHELLSIGHT_PROVIDERS_FILE, { providers: next })
  return provider
}

export async function deleteCustomProvider(id: string): Promise<void> {
  const providerId = normalizeProviderId(id)
  const current = await listCustomProviders()
  await writeJsonAtomic(SHELLSIGHT_PROVIDERS_FILE, {
    providers: current.filter((p) => p.id !== providerId),
  })
}

function validateCustomProvider(input: CustomProvider): CustomProvider | null {
  if (!input || typeof input !== 'object') return null
  const id = normalizeProviderId(String(input.id || input.label || ''))
  const label = providerString(input.label || id, 'label', 40, true)
  const command = providerString(input.command, 'command', 2000, true)
  if (!id || !label || !command) return null
  return {
    id,
    label,
    command,
    args: providerString(input.args, 'args', 8000),
    resumeArgs: providerString(input.resumeArgs, 'resumeArgs', 8000),
    promptArgs: providerString(input.promptArgs, 'promptArgs', 8000),
    iconSvg: sanitizeSvg(providerString(input.iconSvg, 'iconSvg', 12_000)),
    iconColor: sanitizeIconColor(input.iconColor),
  }
}

// ---- Workspace ---------------------------------------------------------

export async function loadWorkspace(): Promise<WorkspaceFile> {
  const data = await readJson<WorkspaceFile>(SHELLSIGHT_WORKSPACE_FILE, {
    panes: [],
  })
  if (!Array.isArray(data.panes)) return { panes: [] }
  const panes = data.panes.filter(
      (p) =>
        p &&
        typeof p.provider === 'string' &&
        normalizeProviderId(p.provider) === p.provider &&
        typeof p.projectPath === 'string' &&
        p.projectPath.length > 0,
    )
  const existing = []
  for (const pane of panes.slice(0, 12)) {
    try {
      const stat = await fs.stat(pane.projectPath)
      if (stat.isDirectory()) existing.push(pane)
    } catch {
      /* skip stale project */
    }
  }
  return { panes: existing }
}

export async function saveWorkspace(panes: WorkspaceFile['panes']): Promise<void> {
  await writeJsonAtomic(SHELLSIGHT_WORKSPACE_FILE, { panes })
}
