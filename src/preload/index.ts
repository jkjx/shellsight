import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  ChangeEvent,
  CustomProvider,
  ShellSightAPI,
  Project,
  Provider,
  PtyCommand,
  PtyData,
  PtyExit,
  PtyActivity,
  ClaudeBackgroundSession,
  PtyStartOptions,
  PtyStarted,
  ProjectDirectoryListing,
  Schedule,
  ScheduleRuntimeEvent,
  SearchHit,
  Session,
  Settings,
  WorkspacePane,
} from '../shared/types.js'

const api: ShellSightAPI = {
  // System
  getProviderAvailability: () =>
    ipcRenderer.invoke('system:providerAvailability') as Promise<
      import('../shared/types.js').ProviderAvailability
    >,
  listProviders: () =>
    ipcRenderer.invoke('system:providers') as Promise<
      import('../shared/types.js').ProviderDefinition[]
    >,

  // Projects
  listProjects: () => ipcRenderer.invoke('projects:list') as Promise<Project[]>,
  addProject: (path) =>
    ipcRenderer.invoke('projects:add', path) as Promise<Project | undefined>,
  removeProject: (id) => ipcRenderer.invoke('projects:remove', id),
  setProjectArchived: (id, archived) =>
    ipcRenderer.invoke('projects:setArchived', id, archived),
  setProjectName: (id, name) =>
    ipcRenderer.invoke('projects:setName', id, name),
  setProjectExpanded: (id, expanded) =>
    ipcRenderer.invoke('projects:setExpanded', id, expanded),
  reorderProjects: (ids) => ipcRenderer.invoke('projects:reorder', ids),
  listProjectDirectory: (projectPath, relativePath) =>
    ipcRenderer.invoke(
      'projects:listDirectory',
      projectPath,
      relativePath,
    ) as Promise<ProjectDirectoryListing>,
  revealProjectItem: (projectPath, relativePath) =>
    ipcRenderer.invoke('projects:revealItem', projectPath, relativePath),
  openProjectItem: (projectPath, relativePath) =>
    ipcRenderer.invoke('projects:openItem', projectPath, relativePath),
  moveProjectItem: (projectPath, sourceRelativePath, targetDirectoryRelativePath) =>
    ipcRenderer.invoke(
      'projects:moveItem',
      projectPath,
      sourceRelativePath,
      targetDirectoryRelativePath,
    ),
  moveProjectItems: (projectPath, sourceRelativePaths, targetDirectoryRelativePath) =>
    ipcRenderer.invoke(
      'projects:moveItems',
      projectPath,
      sourceRelativePaths,
      targetDirectoryRelativePath,
    ),
  createProjectItem: (projectPath, targetDirectoryRelativePath, name, kind) =>
    ipcRenderer.invoke('projects:createItem', projectPath, targetDirectoryRelativePath, name, kind),
  renameProjectItem: (projectPath, sourceRelativePath, name) =>
    ipcRenderer.invoke('projects:renameItem', projectPath, sourceRelativePath, name),
  duplicateProjectItems: (projectPath, sourceRelativePaths, targetDirectoryRelativePath) =>
    ipcRenderer.invoke('projects:duplicateItems', projectPath, sourceRelativePaths, targetDirectoryRelativePath),
  importProjectItems: (projectPath, sourceAbsolutePaths, targetDirectoryRelativePath) =>
    ipcRenderer.invoke('projects:importItems', projectPath, sourceAbsolutePaths, targetDirectoryRelativePath),
  trashProjectItems: (projectPath, sourceRelativePaths) =>
    ipcRenderer.invoke('projects:trashItems', projectPath, sourceRelativePaths),
  copyProjectPaths: (projectPath, sourceRelativePaths, absolute) =>
    ipcRenderer.invoke('projects:copyPaths', projectPath, sourceRelativePaths, absolute),
  quickLookProjectItem: (projectPath, relativePath) =>
    ipcRenderer.invoke('projects:quickLookItem', projectPath, relativePath),
  openProjectItemWith: (projectPath, relativePath) =>
    ipcRenderer.invoke('projects:openItemWith', projectPath, relativePath),

  // Sessions
  listSessions: (projectId) =>
    ipcRenderer.invoke('sessions:list', projectId) as Promise<Session[]>,
  createShellSession: (projectId) =>
    ipcRenderer.invoke('sessions:createShell', projectId) as Promise<Session>,
  setSessionArchived: (provider: Provider, sessionId, archived) =>
    ipcRenderer.invoke('sessions:setArchived', provider, sessionId, archived),
  setSessionTitle: (provider: Provider, sessionId, title) =>
    ipcRenderer.invoke('sessions:setTitle', provider, sessionId, title),
  autoTitleSession: (provider: Provider, sessionId, command) =>
    ipcRenderer.invoke('sessions:autoTitle', provider, sessionId, command),
  setSessionRead: (provider: Provider, sessionId, read) =>
    ipcRenderer.invoke('sessions:setRead', provider, sessionId, read),
  setSessionPinned: (provider: Provider, sessionId, pinned) =>
    ipcRenderer.invoke('sessions:setPinned', provider, sessionId, pinned),
  listPinnedSessions: () =>
    ipcRenderer.invoke('sessions:listPinned') as Promise<Session[]>,
  listJunkSessions: () =>
    ipcRenderer.invoke('sessions:listJunk') as Promise<Session[]>,
  listClaudeBackgroundSessions: () =>
    ipcRenderer.invoke('claude:listBackground') as Promise<
      ClaudeBackgroundSession[]
    >,
  stopClaudeBackgroundSession: (sessionId) =>
    ipcRenderer.invoke('claude:stopBackground', sessionId),
  deleteSession: (provider: Provider, sessionId) =>
    ipcRenderer.invoke('sessions:delete', provider, sessionId),
  bulkSetSessionArchived: (refs, archived) =>
    ipcRenderer.invoke('sessions:bulkSetArchived', refs, archived),
  bulkDeleteSessions: (refs) =>
    ipcRenderer.invoke('sessions:bulkDelete', refs),
  restoreSession: (provider: Provider, sessionId) =>
    ipcRenderer.invoke('sessions:restore', provider, sessionId),

  // Custom providers
  listCustomProviders: () =>
    ipcRenderer.invoke('providers:custom:list') as Promise<CustomProvider[]>,
  saveCustomProvider: (provider) =>
    ipcRenderer.invoke(
      'providers:custom:save',
      provider,
    ) as Promise<CustomProvider>,
  deleteCustomProvider: (id) => ipcRenderer.invoke('providers:custom:delete', id),

  // Search
  search: (q, deep) =>
    ipcRenderer.invoke('search:query', q, deep) as Promise<SearchHit[]>,

  // Workspace
  getWorkspace: () =>
    ipcRenderer.invoke('workspace:get') as Promise<WorkspacePane[]>,
  setWorkspace: (panes) => ipcRenderer.invoke('workspace:set', panes),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<Settings>,
  setSettings: (patch) =>
    ipcRenderer.invoke('settings:set', patch) as Promise<Settings>,

  // Schedules
  listSchedules: () =>
    ipcRenderer.invoke('schedules:list') as Promise<Schedule[]>,
  saveSchedule: (s) =>
    ipcRenderer.invoke('schedules:save', s) as Promise<Schedule>,
  deleteSchedule: (id) => ipcRenderer.invoke('schedules:delete', id),
  runScheduleNow: (id) => ipcRenderer.invoke('schedules:runNow', id),
  onScheduleRuntime: (handler) => {
    const sub = (_e: unknown, payload: ScheduleRuntimeEvent) => handler(payload)
    ipcRenderer.on('schedule:runtime', sub)
    return () => ipcRenderer.removeListener('schedule:runtime', sub)
  },

  onUpdateAvailable: (handler) => {
    const sub = (_e: unknown, payload: { version: string }) => handler(payload)
    ipcRenderer.on('update:available', sub)
    return () => ipcRenderer.removeListener('update:available', sub)
  },
  onUpdateDownloaded: (handler) => {
    const sub = (_e: unknown, payload: { version: string }) => handler(payload)
    ipcRenderer.on('update:downloaded', sub)
    return () => ipcRenderer.removeListener('update:downloaded', sub)
  },

  // Pty
  ptyStart: (opts: PtyStartOptions) =>
    ipcRenderer.invoke('pty:start', opts) as Promise<PtyStarted>,
  ptyWrite: (paneId, data) => {
    // Main rejects writes over 1 MB outright; a large paste arrives from
    // xterm as a single string, so slice it here. Order is preserved (same
    // channel), but each chunk is UTF-8-encoded separately by node-pty, so
    // never split a surrogate pair across chunks.
    const CHUNK = 256 * 1024
    if (data.length <= CHUNK) {
      ipcRenderer.send('pty:write', paneId, data)
      return
    }
    let i = 0
    while (i < data.length) {
      let end = Math.min(i + CHUNK, data.length)
      const last = data.charCodeAt(end - 1)
      if (end < data.length && last >= 0xd800 && last <= 0xdbff) end -= 1
      ipcRenderer.send('pty:write', paneId, data.slice(i, end))
      i = end
    }
  },
  ptyResize: (paneId, cols, rows) =>
    ipcRenderer.send('pty:resize', paneId, cols, rows),
  ptyKill: (paneId) => ipcRenderer.send('pty:kill', paneId),

  // Events
  onPtyData: (handler) => {
    const sub = (_e: unknown, payload: PtyData) => handler(payload)
    ipcRenderer.on('pty:data', sub)
    return () => ipcRenderer.removeListener('pty:data', sub)
  },
  onPtyExit: (handler) => {
    const sub = (_e: unknown, payload: PtyExit) => handler(payload)
    ipcRenderer.on('pty:exit', sub)
    return () => ipcRenderer.removeListener('pty:exit', sub)
  },
  onPtyCommand: (handler) => {
    const sub = (_e: unknown, payload: PtyCommand) => handler(payload)
    ipcRenderer.on('pty:command', sub)
    return () => ipcRenderer.removeListener('pty:command', sub)
  },
  onPtyActivity: (handler) => {
    const sub = (_e: unknown, payload: PtyActivity) => handler(payload)
    ipcRenderer.on('pty:activity', sub)
    return () => ipcRenderer.removeListener('pty:activity', sub)
  },
  onPaneFocusRequested: (handler) => {
    const sub = (_e: unknown, payload: { paneId: string }) => handler(payload)
    ipcRenderer.on('pane:focusRequested', sub)
    return () => ipcRenderer.removeListener('pane:focusRequested', sub)
  },
  onChange: (handler) => {
    const sub = (_e: unknown, payload: ChangeEvent) => handler(payload)
    ipcRenderer.on('change', sub)
    return () => ipcRenderer.removeListener('change', sub)
  },

  // Notifications
  notifyPaneAttention: (paneId, title, body) =>
    ipcRenderer.send('notifications:paneAttention', paneId, title, body),

  // OS
  getPathForFile: (file) =>
    webUtils.getPathForFile(
      file as Parameters<typeof webUtils.getPathForFile>[0],
    ),
  pickFolder: () =>
    ipcRenderer.invoke('dialog:pickFolder') as Promise<string | null>,
  revealInFinder: (path) => ipcRenderer.invoke('shell:reveal', path),
  revealPath: (target) => ipcRenderer.invoke('shell:revealPath', target),
  revealTerminalPath: (projectPath, token) =>
    ipcRenderer.invoke('shell:revealTerminalPath', projectPath, token),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  confirm: (options) =>
    ipcRenderer.invoke('dialog:confirm', options) as Promise<boolean>,
}

contextBridge.exposeInMainWorld('shellsight', api)
