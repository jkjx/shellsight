import {
  BrowserWindow,
  Notification,
  clipboard,
  dialog,
  ipcMain,
  shell,
  type IpcMainInvokeEvent,
  type MessageBoxOptions,
  type OpenDialogOptions,
} from 'electron'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type {
  ChangeEvent,
  ConfirmOptions,
  CustomProvider,
  Provider,
  PtyActivity,
  PtyStartOptions,
  Schedule,
  Session,
  SessionRefInput,
  Settings,
  WorkspacePane,
} from '../shared/types.js'
import { clampZoom } from '../shared/zoom.js'
import {
  listClaudeBackgroundSessions,
  stopClaudeBackgroundSession,
} from './claude-background.js'
import { resolveSessionBatch } from './session-batch.js'
import { PtyManager } from './pty.js'
import { isKnownProvider, listProviderDefinitions } from './providers.js'
import { SchedulerManager } from './scheduler.js'
import {
  listProjects,
  listSessions,
  search,
  storeFor,
} from './stores/index.js'
import {
  createProjectItem,
  duplicateProjectItems,
  findProjectFile,
  importExternalItems,
  listProjectDirectory,
  moveProjectItem,
  moveProjectItems,
  renameProjectItem,
  resolveExistingProjectItem,
} from './filesystem.js'
import {
  ensureShellSightDirs,
  addProjectMeta,
  autoTitleShellSession,
  createShellSession,
  deleteCustomProvider,
  deleteSessionMeta,
  deleteShellSession,
  listCustomProviders,
  listSessionMetas,
  listShellSessions,
  loadSessionMeta,
  loadProjects,
  loadSettings,
  loadWorkspace,
  patchShellSession,
  patchProject,
  removeProjectMeta,
  reorderProjects,
  saveSessionMeta,
  saveSettings,
  saveCustomProvider,
  saveWorkspace,
  restoreShellSession,
  trashShellSession,
} from './store.js'
import { isSafeSessionId } from './ids.js'
import { titleFromCommand } from './title-from-command.js'
import { Watcher } from './watcher.js'
import { resolveOnPath } from './which.js'
import {
  validatePtyStartOptions,
  validateSchedule,
  validateSettingsPatch,
  validateWorkspacePanes,
} from './validation.js'

async function assertProvider(provider: Provider): Promise<void> {
  if (!(await isKnownProvider(provider))) {
    throw new Error(`Invalid provider: ${provider}`)
  }
}

async function assertScheduleProvider(provider: Provider): Promise<void> {
  const def = (await listProviderDefinitions()).find((p) => p.id === provider)
  if (!def || !def.supportsSchedules) {
    throw new Error(`Provider does not support schedules: ${provider}`)
  }
}

function assertSafeSessionId(sessionId: string): void {
  if (!isSafeSessionId(sessionId)) {
    throw new Error(`Invalid session id: ${sessionId}`)
  }
}

function assertString(value: unknown, name: string, max = 4000): string {
  if (typeof value !== 'string') throw new Error(`${name} must be a string`)
  if (value.length > max) throw new Error(`${name} is too long`)
  return value
}

export interface IpcContext {
  pty: PtyManager
  watcher: Watcher
  scheduler: SchedulerManager
  getWindow: () => BrowserWindow | null
  startupReady?: Promise<void>
}

type Handler<Args extends unknown[], R> = (
  e: IpcMainInvokeEvent,
  ...args: Args
) => Promise<R> | R

let trustedWindow: (() => BrowserWindow | null) | null = null
const isSmokeTest = process.env['SHELLSIGHT_SMOKE_TEST'] === '1'
const execFileAsync = promisify(execFile)

function isTrustedSender(e: Pick<IpcMainInvokeEvent, 'sender'>): boolean {
  const win = trustedWindow?.()
  return Boolean(
    win && !win.isDestroyed() && e.sender.id === win.webContents.id,
  )
}

/**
 * Wrap an ipcMain.handle handler so a thrown error gets logged in main and
 * surfaced to the renderer as a normal-looking Error rather than a serialized
 * "Error invoking remote method" stack. Without this, unhandled promise
 * rejections in handlers can take down the renderer's UX with cryptic errors.
 */
function handle<Args extends unknown[], R>(
  channel: string,
  fn: Handler<Args, R>,
): void {
  ipcMain.handle(channel, async (e, ...args) => {
    try {
      if (!isTrustedSender(e)) throw new Error('Untrusted IPC sender')
      return await fn(e, ...(args as Args))
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[ipc] ${channel} failed:`, err)
      throw new Error(msg)
    }
  })
}

export function registerIpc(ctx: IpcContext): void {
  const { pty, watcher, scheduler, getWindow, startupReady = Promise.resolve() } = ctx
  trustedWindow = getWindow
  const pickedProjectPaths = new Set<string>()

  const assertKnownProjectPath = async (projectPath: string): Promise<string> => {
    projectPath = assertString(projectPath, 'projectPath')
    const projects = await listProjects()
    if (!projects.some((project) => project.path === projectPath)) {
      throw new Error('Project is not registered in ShellSight')
    }
    return projectPath
  }

  const assertAddableProjectPath = async (path: string): Promise<string> => {
    path = assertString(path, 'path')
    if (pickedProjectPaths.delete(path)) return path
    const projects = await listProjects()
    if (projects.some((project) => project.path === path)) return path
    throw new Error('Project must be selected with the native folder picker')
  }

  const assertKnownSession = async (
    provider: Provider,
    sessionId: string,
  ): Promise<Session> => {
    await assertProvider(provider)
    assertSafeSessionId(sessionId)
    for (const project of await listProjects()) {
      const sessions = await listSessions(project.path)
      const session = sessions.find(
        (item) => item.provider === provider && item.id === sessionId,
      )
      if (session) return session
    }
    throw new Error('Session is not registered in ShellSight')
  }

  // Resolve a batch of session refs to their live Session records, listing each
  // referenced project's sessions exactly once. This keeps bulk archive/delete
  // at O(projects) disk scans instead of O(refs × projects) — the per-ref
  // assertKnownSession() scan is what makes bulk actions lag. See
  // resolveSessionBatch in session-batch.ts for the pure, tested logic.
  const loadSessionBatch = (refs: ReadonlyArray<SessionRefInput>) =>
    resolveSessionBatch(refs, { listProjects, listSessions })

  // ---- System ------------------------------------------------------------

  handle('system:providerAvailability', async () => {
    await startupReady
    const settings = await loadSettings()
    const custom = await listCustomProviders()
    const providers = await listProviderDefinitions()
    const entries = await Promise.all(
      providers.map(async (provider) => {
        const bin =
          provider.id === 'claude'
            ? settings.claudeBin || 'claude'
            : provider.id === 'codex'
              ? settings.codexBin || 'codex'
              : provider.id === 'opencode'
                ? settings.opencodeBin || 'opencode'
                : provider.id === 'kilo'
                  ? settings.kiloBin || 'kilo'
                  : provider.id === 'shell'
                    ? settings.customShell || process.env.SHELL || '/bin/zsh'
                    : custom.find((p) => p.id === provider.id)?.command
        return [provider.id, bin ? (await resolveOnPath(bin)) !== null : false]
      }),
    )
    return Object.fromEntries(entries)
  })

  handle('system:providers', async () => listProviderDefinitions())

  // ---- Projects ----------------------------------------------------------

  handle('projects:list', async () => listProjects())

  handle('projects:add', async (_e, path: string) => {
    path = await assertAddableProjectPath(path)
    const stat = await fs.stat(path).catch(() => null)
    if (!stat || !stat.isDirectory()) throw new Error(`Not a directory: ${path}`)
    await addProjectMeta(path)
    const all = await listProjects()
    return all.find((p) => p.path === path)
  })

  handle('projects:remove', async (_e, id: string) => {
    id = assertString(id, 'id')
    await removeProjectMeta(id)
  })

  handle(
    'projects:setArchived',
    async (_e, id: string, archived: boolean) => {
      id = await assertKnownProjectPath(id)
      if (typeof archived !== 'boolean') throw new Error('archived must be a boolean')
      await patchProject(id, { archived })
    },
  )

  handle('projects:setName', async (_e, id: string, name: string) => {
    id = await assertKnownProjectPath(id)
    name = assertString(name, 'name', 120).trim()
    await patchProject(id, { name })
  })

  handle(
    'projects:setExpanded',
    async (_e, id: string, expanded: boolean) => {
      id = await assertKnownProjectPath(id)
      if (typeof expanded !== 'boolean') throw new Error('expanded must be a boolean')
      await patchProject(id, { expanded })
    },
  )

  handle(
    'projects:reorder',
    async (_e, orderedIds: string[]) => {
      if (!Array.isArray(orderedIds)) throw new Error('orderedIds must be an array')
      orderedIds = orderedIds.slice(0, 500).map((id) => assertString(id, 'id'))
      const known = new Set((await listProjects()).map((project) => project.id))
      if (!orderedIds.every((id) => known.has(id))) {
        throw new Error('Cannot reorder an unknown project')
      }
      await reorderProjects(orderedIds)
    },
  )

  handle(
    'projects:listDirectory',
    async (_e, projectPath: string, relativePath = '') => {
      projectPath = await assertKnownProjectPath(projectPath)
      return listProjectDirectory(
        projectPath,
        assertString(relativePath, 'relativePath'),
      )
    },
  )

  handle(
    'projects:revealItem',
    async (_e, projectPath: string, relativePath = '') => {
      projectPath = await assertKnownProjectPath(projectPath)
      const item = await resolveExistingProjectItem(
        projectPath,
        assertString(relativePath, 'relativePath'),
      )
      shell.showItemInFolder(item)
    },
  )

  handle(
    'projects:openItem',
    async (_e, projectPath: string, relativePath: string) => {
      projectPath = await assertKnownProjectPath(projectPath)
      const item = await resolveExistingProjectItem(
        projectPath,
        assertString(relativePath, 'relativePath'),
      )
      const error = await shell.openPath(item)
      if (error) throw new Error(error)
    },
  )

  handle(
    'projects:moveItem',
    async (
      _e,
      projectPath: string,
      sourceRelativePath: string,
      targetDirectoryRelativePath = '',
    ) =>
      moveProjectItem(
        await assertKnownProjectPath(projectPath),
        assertString(sourceRelativePath, 'sourceRelativePath'),
        assertString(targetDirectoryRelativePath, 'targetDirectoryRelativePath'),
      ),
  )

  handle(
    'projects:moveItems',
    async (
      _e,
      projectPath: string,
      sourceRelativePaths: string[],
      targetDirectoryRelativePath = '',
    ) => {
      if (!Array.isArray(sourceRelativePaths)) throw new Error('sourceRelativePaths must be an array')
      await moveProjectItems(
        await assertKnownProjectPath(projectPath),
        sourceRelativePaths.map((path) => assertString(path, 'sourceRelativePath')),
        assertString(targetDirectoryRelativePath, 'targetDirectoryRelativePath'),
      )
    },
  )

  handle(
    'projects:createItem',
    async (
      _e,
      projectPath: string,
      targetDirectoryRelativePath: string,
      name: string,
      kind: 'file' | 'directory',
    ) => {
      if (kind !== 'file' && kind !== 'directory') throw new Error('Invalid item kind')
      return createProjectItem(
        await assertKnownProjectPath(projectPath),
        assertString(targetDirectoryRelativePath, 'targetDirectoryRelativePath'),
        assertString(name, 'name', 255),
        kind,
      )
    },
  )

  handle(
    'projects:renameItem',
    async (_e, projectPath: string, sourceRelativePath: string, name: string) =>
      renameProjectItem(
        await assertKnownProjectPath(projectPath),
        assertString(sourceRelativePath, 'sourceRelativePath'),
        assertString(name, 'name', 255),
      ),
  )

  handle(
    'projects:duplicateItems',
    async (_e, projectPath: string, sourceRelativePaths: string[], targetDirectoryRelativePath?: string) => {
      if (!Array.isArray(sourceRelativePaths)) throw new Error('sourceRelativePaths must be an array')
      return duplicateProjectItems(
        await assertKnownProjectPath(projectPath),
        sourceRelativePaths.map((path) => assertString(path, 'sourceRelativePath')),
        targetDirectoryRelativePath === undefined
          ? undefined
          : assertString(targetDirectoryRelativePath, 'targetDirectoryRelativePath'),
      )
    },
  )

  handle(
    'projects:importItems',
    async (
      _e,
      projectPath: string,
      sourceAbsolutePaths: string[],
      targetDirectoryRelativePath = '',
    ) => {
      projectPath = await assertKnownProjectPath(projectPath)
      if (!Array.isArray(sourceAbsolutePaths)) throw new Error('sourceAbsolutePaths must be an array')
      return importExternalItems(
        projectPath,
        sourceAbsolutePaths
          .slice(0, 500)
          .map((path) => assertString(path, 'sourceAbsolutePath')),
        assertString(targetDirectoryRelativePath, 'targetDirectoryRelativePath'),
      )
    },
  )

  handle(
    'projects:trashItems',
    async (_e, projectPath: string, sourceRelativePaths: string[]) => {
      projectPath = await assertKnownProjectPath(projectPath)
      if (!Array.isArray(sourceRelativePaths)) throw new Error('sourceRelativePaths must be an array')
      for (const sourceRelativePath of sourceRelativePaths) {
        const item = await resolveExistingProjectItem(
          projectPath,
          assertString(sourceRelativePath, 'sourceRelativePath'),
          false,
        )
        await shell.trashItem(item)
      }
    },
  )

  handle(
    'projects:copyPaths',
    async (_e, projectPath: string, sourceRelativePaths: string[], absolute: boolean) => {
      projectPath = await assertKnownProjectPath(projectPath)
      if (!Array.isArray(sourceRelativePaths)) throw new Error('sourceRelativePaths must be an array')
      if (typeof absolute !== 'boolean') throw new Error('absolute must be a boolean')
      const paths = await Promise.all(
        sourceRelativePaths.map(async (sourceRelativePath) => {
          sourceRelativePath = assertString(sourceRelativePath, 'sourceRelativePath')
          const resolved = await resolveExistingProjectItem(
            projectPath,
            sourceRelativePath,
          )
          return absolute ? resolved : sourceRelativePath
        }),
      )
      clipboard.writeText(paths.join('\n'))
    },
  )

  handle(
    'projects:quickLookItem',
    async (_e, projectPath: string, relativePath: string) => {
      const item = await resolveExistingProjectItem(
        await assertKnownProjectPath(projectPath),
        assertString(relativePath, 'relativePath'),
      )
      getWindow()?.previewFile(item)
    },
  )

  handle(
    'projects:openItemWith',
    async (_e, projectPath: string, relativePath: string) => {
      const item = await resolveExistingProjectItem(
        await assertKnownProjectPath(projectPath),
        assertString(relativePath, 'relativePath'),
      )
      const options: OpenDialogOptions = {
        title: 'Open With',
        defaultPath: '/Applications',
        properties: ['openFile'],
      }
      const win = getWindow()
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      const application = result.filePaths[0]
      if (!result.canceled && application) {
        if (!application.endsWith('.app')) {
          throw new Error('Choose a macOS application bundle')
        }
        await execFileAsync('/usr/bin/open', ['-a', application, item])
      }
    },
  )

  // ---- Sessions ----------------------------------------------------------

  const JUNK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

  const hardDeleteSession = async (
    provider: Provider,
    sessionId: string,
  ): Promise<void> => {
    if (provider === 'shell') {
      await deleteShellSession(sessionId)
      return
    }
    const store = storeFor(provider)
    if (store?.deleteSession) await store.deleteSession(sessionId)
  }

  const purgeExpiredJunkSessions = async (): Promise<void> => {
    const cutoff = Date.now() - JUNK_RETENTION_MS
    for (const session of await listShellSessions()) {
      if (session.trashedAt && session.trashedAt < cutoff) {
        await deleteShellSession(session.id)
      }
    }
    for (const { provider, sessionId, meta } of await listSessionMetas()) {
      if (provider === 'shell' || !meta.trashedAt || meta.trashedAt >= cutoff) {
        continue
      }
      await hardDeleteSession(provider, sessionId)
      await deleteSessionMeta(provider, sessionId)
    }
  }

  const listJunkSessions = async (): Promise<Session[]> => {
    await purgeExpiredJunkSessions()
    const sessions: Session[] = []
    for (const session of await listShellSessions()) {
      if (session.trashedAt) sessions.push(session)
    }
    for (const { provider, sessionId, meta } of await listSessionMetas()) {
      if (provider === 'shell' || !meta.trashedAt || !meta.trashedProjectId) {
        continue
      }
      sessions.push({
        id: sessionId,
        provider,
        projectId: meta.trashedProjectId,
        title: meta.customTitle ?? meta.trashedTitle ?? `Session · ${sessionId.slice(0, 8)}`,
        preview: meta.trashedPreview,
        archived: meta.archived ?? false,
        createdAt: meta.trashedAt,
        updatedAt: meta.trashedAt,
        readAt: meta.readAt,
        pinned: meta.pinned,
        trashedAt: meta.trashedAt,
      })
    }
    sessions.sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0))
    return sessions
  }

  void purgeExpiredJunkSessions().catch((err) =>
    console.error('[sessions] purge expired junk failed:', err),
  )

  handle('sessions:list', async (_e, projectPath: string) =>
    listSessions(await assertKnownProjectPath(projectPath)),
  )

  handle('sessions:createShell', async (_e, projectPath: string) => {
    projectPath = await assertKnownProjectPath(projectPath)
    const session = await createShellSession(projectPath)
    watcher.emit('change', { kind: 'sessions' } satisfies ChangeEvent)
    return session
  })

  handle(
    'sessions:setArchived',
    async (_e, provider: Provider, sessionId: string, archived: boolean) => {
      if (typeof archived !== 'boolean')
        throw new Error('archived must be a boolean')
      await assertKnownSession(provider, sessionId)
      if (provider === 'shell') {
        await patchShellSession(sessionId, { archived, updatedAt: Date.now() })
        return
      }
      await saveSessionMeta(provider, sessionId, { archived })
    },
  )

  handle(
    'sessions:setTitle',
    async (_e, provider: Provider, sessionId: string, title: string) => {
      title = assertString(title, 'title', 200)
      await assertKnownSession(provider, sessionId)
      if (provider === 'shell') {
        // A manual rename locks the title — never auto-retitle it again.
        await patchShellSession(sessionId, {
          title,
          updatedAt: Date.now(),
          autoTitled: false,
        })
        return
      }
      await saveSessionMeta(provider, sessionId, { customTitle: title })
    },
  )

  handle(
    'sessions:autoTitle',
    async (_e, provider: Provider, sessionId: string, command: string) => {
      // Only ShellSight-owned shell sessions are auto-titled this way; the AI
      // providers already derive titles from their own session history.
      if (provider !== 'shell') return
      assertSafeSessionId(sessionId)
      const title = titleFromCommand(assertString(command, 'command'))
      if (!title) return
      await autoTitleShellSession(sessionId, title)
      // The sessions-dir watcher will refresh the sidebar once the file write
      // settles; no manual change event needed.
    },
  )

  handle(
    'sessions:setRead',
    async (_e, provider: Provider, sessionId: string, read: boolean) => {
      await assertKnownSession(provider, sessionId)
      // read → stamp "now"; unread → 0 so updatedAt > readAt is always true.
      const readAt = read ? Date.now() : 0
      if (provider === 'shell') {
        // Don't touch updatedAt — read state must not count as activity.
        await patchShellSession(sessionId, { readAt })
        return
      }
      await saveSessionMeta(provider, sessionId, { readAt })
    },
  )

  handle(
    'sessions:setPinned',
    async (_e, provider: Provider, sessionId: string, pinned: boolean) => {
      await assertKnownSession(provider, sessionId)
      if (provider === 'shell') {
        // Don't touch updatedAt — pinning must not count as activity.
        await patchShellSession(sessionId, { pinned })
        return
      }
      await saveSessionMeta(provider, sessionId, { pinned })
    },
  )

  handle('sessions:listPinned', async () => {
    const pinned: Session[] = []
    for (const project of await listProjects()) {
      try {
        for (const session of await listSessions(project.path)) {
          if (session.pinned) pinned.push(session)
        }
      } catch {
        /* one unreadable project must not sink the whole pinned list */
      }
    }
    pinned.sort((a, b) => b.updatedAt - a.updatedAt)
    return pinned
  })

  handle('sessions:listJunk', async () => listJunkSessions())

  // Resolved Claude binary, or null when Claude is disabled or not installed.
  const claudeCommand = async (): Promise<string | null> => {
    if (!(await isKnownProvider('claude'))) return null
    const settings = await loadSettings()
    return resolveOnPath(settings.claudeBin || 'claude')
  }

  handle('claude:listBackground', async () => {
    const cmd = await claudeCommand()
    return cmd ? listClaudeBackgroundSessions(cmd) : []
  })

  handle('claude:stopBackground', async (_e, sessionId: string) => {
    assertSafeSessionId(sessionId)
    const cmd = await claudeCommand()
    if (!cmd) throw new Error('Claude Code is not available')
    await stopClaudeBackgroundSession(cmd, sessionId)
  })

  handle(
    'sessions:delete',
    async (_e, provider: Provider, sessionId: string) => {
      const session = await assertKnownSession(provider, sessionId)
      if (provider === 'shell') {
        await trashShellSession(sessionId)
        return
      }
      await saveSessionMeta(provider, sessionId, {
        trashedAt: Date.now(),
        trashedProjectId: session.projectId,
        trashedTitle: session.title,
        trashedPreview: session.preview,
        pinned: false,
      })
    },
  )

  handle(
    'sessions:bulkSetArchived',
    async (
      _e,
      refs: { provider: Provider; projectId: string; sessionId: string }[],
      archived: boolean,
    ) => {
      if (typeof archived !== 'boolean')
        throw new Error('archived must be a boolean')
      const sessions = await loadSessionBatch(refs)
      const stamp = Date.now()
      await Promise.all(
        sessions.map((s) =>
          s.provider === 'shell'
            ? patchShellSession(s.id, { archived, updatedAt: stamp })
            : saveSessionMeta(s.provider, s.id, { archived }),
        ),
      )
      watcher.emit('change', { kind: 'sessions' } satisfies ChangeEvent)
    },
  )

  handle(
    'sessions:bulkDelete',
    async (
      _e,
      refs: { provider: Provider; projectId: string; sessionId: string }[],
    ) => {
      const sessions = await loadSessionBatch(refs)
      const stamp = Date.now()
      await Promise.all(
        sessions.map((s) =>
          s.provider === 'shell'
            ? trashShellSession(s.id)
            : saveSessionMeta(s.provider, s.id, {
                trashedAt: stamp,
                trashedProjectId: s.projectId,
                trashedTitle: s.title,
                trashedPreview: s.preview,
                pinned: false,
              }),
        ),
      )
      watcher.emit('change', { kind: 'sessions' } satisfies ChangeEvent)
    },
  )

  handle(
    'sessions:restore',
    async (_e, provider: Provider, sessionId: string) => {
      await assertProvider(provider)
      assertSafeSessionId(sessionId)
      if (provider === 'shell') {
        await restoreShellSession(sessionId)
        return
      }
      const meta = await loadSessionMeta(provider, sessionId)
      if (!meta.trashedAt) return
      await saveSessionMeta(provider, sessionId, {
        trashedAt: undefined,
        trashedProjectId: undefined,
        trashedTitle: undefined,
        trashedPreview: undefined,
      })
    },
  )

  // ---- Custom providers ------------------------------------------------

  handle('providers:custom:list', async () => listCustomProviders())

  handle('providers:custom:save', async (_e, provider: CustomProvider) => {
    const saved = await saveCustomProvider(provider)
    watcher.emit('change', { kind: 'settings' } satisfies ChangeEvent)
    return saved
  })

  handle('providers:custom:delete', async (_e, id: string) => {
    id = assertString(id, 'id', 80)
    await deleteCustomProvider(id)
    const settings = await loadSettings()
    if (settings.defaultProvider === id) {
      await saveSettings({ defaultProvider: 'claude' })
    }
    watcher.emit('change', { kind: 'settings' } satisfies ChangeEvent)
  })

  // ---- Search -----------------------------------------------------------

  handle('search:query', async (_e, query: string, deep?: boolean) =>
    search(assertString(query, 'query', 500), deep === true),
  )

  // ---- Workspace --------------------------------------------------------

  handle('workspace:get', async () => {
    if (isSmokeTest) return []
    const workspace = await loadWorkspace()
    const knownProjects = new Set(
      (await listProjects()).map((project) => project.path),
    )
    const out = []
    for (const pane of workspace.panes) {
      if ((await isKnownProvider(pane.provider)) && knownProjects.has(pane.projectPath)) {
        out.push(pane)
      }
    }
    return out
  })

  handle('workspace:set', async (_e, panes: WorkspacePane[]) => {
    if (isSmokeTest) return
    const validated = validateWorkspacePanes(panes)
    for (const pane of validated) await assertProvider(pane.provider)
    for (const pane of validated) await assertKnownProjectPath(pane.projectPath)
    await saveWorkspace(
      validated
        .map((p) => ({
          provider: p.provider,
          projectPath: p.projectPath,
          sessionId: p.sessionId,
          active: p.active,
        })),
    )
  })

  // ---- Settings ---------------------------------------------------------

  handle('settings:get', async () => loadSettings())

  handle('settings:set', async (_e, patch: Partial<Settings>) => {
    const validated = validateSettingsPatch(patch)
    if (validated.defaultProvider) await assertProvider(validated.defaultProvider)
    const next = await saveSettings(validated)
    if (validated.zoomFactor != null) {
      const win = getWindow()
      if (win && !win.isDestroyed()) {
        win.webContents.setZoomFactor(clampZoom(validated.zoomFactor))
      }
    }
    watcher.emit('change', { kind: 'settings' } satisfies ChangeEvent)
    return next
  })

  // ---- Schedules --------------------------------------------------------

  handle('schedules:list', async () => scheduler.list())
  handle('schedules:save', async (_e, schedule: Schedule) => {
    const validated = validateSchedule(schedule)
    await assertScheduleProvider(validated.provider)
    await assertKnownProjectPath(validated.projectPath)
    return scheduler.save(validated)
  })
  handle('schedules:delete', async (_e, id: string) =>
    scheduler.delete(assertString(id, 'id', 120)),
  )
  handle('schedules:runNow', async (_e, id: string) =>
    scheduler.fire(assertString(id, 'id', 120)),
  )

  // ---- Pty --------------------------------------------------------------

  handle('pty:start', async (_e, opts: PtyStartOptions) => {
    await startupReady
    const validated = validatePtyStartOptions(opts)
    await assertProvider(validated.provider)
    await assertKnownProjectPath(validated.projectPath)
    if (validated.resumeSessionId) assertSafeSessionId(validated.resumeSessionId)
    if (validated.provider === 'shell' && validated.resumeSessionId) {
      await patchShellSession(validated.resumeSessionId, { updatedAt: Date.now() })
    }
    const paneId = await pty.start(validated)
    return { paneId }
  })

  ipcMain.on('pty:write', (_e, paneId: string, data: string) => {
    if (!isTrustedSender(_e)) return
    if (typeof paneId !== 'string' || typeof data !== 'string') return
    if (!isSafeSessionId(paneId) || data.length > 1_000_000) return
    pty.write(paneId, data)
  })

  ipcMain.on(
    'pty:resize',
    (_e, paneId: string, cols: number, rows: number) => {
      if (!isTrustedSender(_e)) return
      if (typeof paneId !== 'string' || !isSafeSessionId(paneId)) return
      if (!Number.isInteger(cols) || !Number.isInteger(rows)) return
      pty.resize(paneId, cols, rows)
    },
  )

  ipcMain.on('pty:kill', (_e, paneId: string) => {
    if (!isTrustedSender(_e)) return
    if (typeof paneId !== 'string' || !isSafeSessionId(paneId)) return
    pty.kill(paneId)
  })

  // Safe-send guard: during quit, pty processes emit final data while
  // webContents is being destroyed. `Object has been destroyed` crashes the
  // main process unless we check + try/catch.
  const safeSend = (channel: string, payload: unknown) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    const wc = win.webContents
    if (wc.isDestroyed()) return
    try {
      wc.send(channel, payload)
    } catch {
      /* renderer torn down mid-send */
    }
  }

  pty.on('data', (paneId: string, chunk: string) => {
    safeSend('pty:data', { paneId, data: chunk })
  })
  pty.on('exit', (paneId: string, exitCode: number) => {
    safeSend('pty:exit', { paneId, exitCode })
  })
  pty.on(
    'command',
    (paneId: string, info: { command: string; cwd?: string }) => {
      safeSend('pty:command', { paneId, command: info.command, cwd: info.cwd })
    },
  )
  pty.on('activity', (_paneId: string, payload: PtyActivity) => {
    safeSend('pty:activity', payload)
  })

  ipcMain.on(
    'notifications:paneAttention',
    (_e, paneId: string, title: string, body: string) => {
      if (!isTrustedSender(_e)) return
      if (
        typeof paneId !== 'string' ||
        !isSafeSessionId(paneId) ||
        typeof title !== 'string' ||
        typeof body !== 'string'
      ) {
        return
      }
      if (!Notification.isSupported()) return
      const n = new Notification({
        title: title.slice(0, 160),
        body: body.slice(0, 500),
        silent: false,
      })
      n.on('click', () => {
        const win = getWindow()
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
        safeSend('pane:focusRequested', { paneId })
      })
      n.show()
    },
  )

  // ---- Watcher -> change events -----------------------------------------

  watcher.on('change', (evt: ChangeEvent) => {
    safeSend('change', evt)
  })
  scheduler.on('started', ({ id }: { id: string }) => {
    safeSend('schedule:runtime', { id, status: 'started' })
  })
  scheduler.on('skipped', ({ id, reason }: { id: string; reason: string }) => {
    safeSend('schedule:runtime', { id, status: 'skipped', message: reason })
  })
  scheduler.on('completed', ({ id }: { id: string }) => {
    safeSend('schedule:runtime', { id, status: 'completed' })
  })

  // ---- Dialog / shell ---------------------------------------------------

  handle('dialog:pickFolder', async () => {
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    if (pickedProjectPaths.size >= 100) pickedProjectPaths.clear()
    pickedProjectPaths.add(picked)
    return picked
  })

  handle('dialog:confirm', async (_e, options: ConfirmOptions) => {
    if (!options || typeof options !== 'object')
      throw new Error('confirm options must be an object')
    const message = assertString(options.message, 'message', 500)
    const title =
      options.title == null
        ? 'ShellSight'
        : assertString(options.title, 'title', 120)
    const detail =
      options.detail == null
        ? undefined
        : assertString(options.detail, 'detail', 1000)
    const confirmLabel =
      options.confirmLabel == null
        ? 'OK'
        : assertString(options.confirmLabel, 'confirmLabel', 80)
    const win = getWindow()
    const dialogOptions: MessageBoxOptions = {
      type: options.destructive ? 'warning' : 'question',
      title,
      message,
      detail,
      buttons: [confirmLabel, 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }
    const result = win
      ? await dialog.showMessageBox(win, dialogOptions)
      : await dialog.showMessageBox(dialogOptions)
    return result.response === 0
  })

  handle('shell:reveal', async (_e, path: string) => {
    path = assertString(path, 'path')
    const expanded = path.startsWith('~')
      ? path.replace(/^~/, homedir())
      : path
    const normalized = resolve(expanded)
    const projects = await listProjects()
    const home = process.env.HOME ? resolve(process.env.HOME) : ''
    const shellsightDir = home ? resolve(home, '.shellsight') : ''
    const allowed =
      projects.some((project) => resolve(project.path) === normalized) ||
      (shellsightDir &&
        (normalized === shellsightDir ||
          normalized.startsWith(`${shellsightDir}/`)))
    if (!allowed) throw new Error('Path is not revealable from ShellSight')
    shell.showItemInFolder(normalized)
  })

  // Reveal a path detected in terminal output. Unlike shell:reveal this isn't
  // limited to known project roots — a session prints paths from anywhere — but
  // showItemInFolder only opens Finder (it never opens/executes the file), and
  // we only reveal paths that actually exist so a misclick on path-like prose
  // is a silent no-op rather than an error popup.
  handle('shell:revealPath', async (_e, target: string) => {
    target = assertString(target, 'target')
    let path = target
    if (path.startsWith('file://')) {
      try {
        path = fileURLToPath(path)
      } catch {
        throw new Error('Malformed file URL')
      }
    } else if (path.startsWith('~')) {
      path = path.replace(/^~/, homedir())
    }
    const normalized = resolve(path)
    try {
      await fs.access(normalized)
    } catch {
      return
    }
    shell.showItemInFolder(normalized)
  })

  // Reveal a file the user clicked in a terminal that was printed as a bare
  // filename ("FINDINGS.md") or a subdirectory-relative path ("2026/notes.md").
  // Such tokens carry no location, so we search the session's project for the
  // best match and reveal it. The walk is bounded and only ever reveals (never
  // opens/executes), so an errant click on path-like prose is a silent no-op.
  // Returns whether a match was found so the caller can fall back if not.
  handle(
    'shell:revealTerminalPath',
    async (_e, projectPath: string, token: string): Promise<boolean> => {
      projectPath = await assertKnownProjectPath(projectPath)
      token = assertString(token, 'token', 1024)
      const match = await findProjectFile(projectPath, token)
      if (!match) return false
      shell.showItemInFolder(match)
      return true
    },
  )

  // Open a link detected in terminal output in the OS default browser. Restrict
  // to web/mail schemes so a session can't coax the app into launching e.g. a
  // file: or custom-scheme URL.
  handle('shell:openExternal', async (_e, url: string) => {
    url = assertString(url, 'url')
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new Error('Malformed URL')
    }
    if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol))
      throw new Error(`Refusing to open ${parsed.protocol} URL`)
    await shell.openExternal(url)
  })

  // Bootstrap: ensure dirs/files exist so chokidar can watch them.
  void ensureShellSightDirs()
    .then(() => loadProjects())
    .catch((err) => console.error('[ipc] bootstrap failed:', err))
}
