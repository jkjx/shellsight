export type Provider = string
export type BuiltInProvider = 'claude' | 'codex' | 'opencode' | 'kilo' | 'shell'

export const ALL_PROVIDERS: BuiltInProvider[] = [
  'claude',
  'codex',
  'opencode',
  'kilo',
  'shell',
]

export interface ProviderDefinition {
  id: Provider
  label: string
  builtIn: boolean
  supportsSessions: boolean
  supportsSchedules: boolean
  canDeleteSessions: boolean
  iconSvg?: string
  iconColor?: string
}

export interface CustomProvider {
  id: Provider
  label: string
  command: string
  /** Shell-style args used for a new interactive session. */
  args?: string
  /** Shell-style args for resume; `{{sessionId}}` is replaced. */
  resumeArgs?: string
  /** Shell-style args for scheduled/non-interactive runs; `{{prompt}}` is replaced. */
  promptArgs?: string
  iconSvg?: string
  iconColor?: string
}

export interface Project {
  /** Stable id — the absolute filesystem path. */
  id: string
  path: string
  name: string
  archived: boolean
  /** Whether the project is expanded in the sidebar; persisted across launches. */
  expanded?: boolean
  /** Per-provider session counts. Excludes archived. */
  sessions: Record<string, number>
  /** Unix ms — most-recent activity across all providers (or addedAt). */
  lastActivity: number
  /** Best-effort git context for this project. */
  git?: {
    branch: string
    dirty: boolean
  }
}

export interface Session {
  /** Provider-native session id. */
  id: string
  provider: Provider
  projectId: string
  title: string
  archived: boolean
  createdAt: number
  updatedAt: number
  /** Last meaningful message we could derive from provider-native history. */
  preview?: string
  /** Unix ms — when the user last viewed this session. A session is "unread"
   *  when updatedAt > readAt (unset means never opened → unread). */
  readAt?: number
  /** Pinned sessions are surfaced in a dedicated "Pinned" sidebar section
   *  (prefixed with their project name) regardless of project expansion. */
  pinned?: boolean
  /** Unix ms — when the session was moved to Junk. Hidden from normal lists. */
  trashedAt?: number
}

export interface PtyStartOptions {
  projectPath: string
  provider: Provider
  /** Resume an existing session of this provider. */
  resumeSessionId?: string
  /** With resumeSessionId (Claude only): branch a copy of that session under a
   *  new id instead of continuing it (`--fork-session`). */
  forkSession?: boolean
  /** Initial terminal dimensions — measured by the renderer before spawn. */
  cols: number
  rows: number
}

export interface LivePane {
  /** Renderer pane key that owns this live pty. */
  openPaneKey: string
  paneId: string
  provider: Provider
  projectPath: string
  /** Set when resuming an existing session. */
  sessionId?: string
  /** A freshly-started session has no sessionId up front; once its provider
   *  writes the session to disk we reconcile the discovered id here, so
   *  re-selecting it in the sidebar focuses this live pane instead of spawning
   *  a duplicate that resumes from scratch. */
  resolvedSessionId?: string
  startedAt: number
  activity: PaneActivityStatus
  lastOutputAt?: number
  /** The pane's agent is sitting at a prompt waiting for the user (e.g. an
   *  approval/permission request). Detected in the renderer by scanning the
   *  terminal screen, so it's independent of the busy/idle activity status. */
  waitingForInput?: boolean
}

export type PaneActivityStatus = 'starting' | 'busy' | 'idle' | 'exited'

export interface PtyStarted {
  paneId: string
}

export interface PtyData {
  paneId: string
  data: string
}

/** A Claude session running as a background session (`claude agents`). */
export interface ClaudeBackgroundSession {
  sessionId: string
  /** Short id that `claude attach` / `claude stop` take. */
  handle: string
  /** Agent activity as the CLI reports it, e.g. "busy" or "idle". */
  status?: string
}

export interface PtyExit {
  paneId: string
  exitCode: number
}

/** A command line the user ran in a shell pane, surfaced by shell integration. */
export interface PtyCommand {
  paneId: string
  command: string
  /** Working directory the command ran in, if the shell reported it. */
  cwd?: string
}

export interface PtyActivity {
  paneId: string
  status: PaneActivityStatus
  lastOutputAt?: number
  changedAt: number
}

export interface WorkspacePane {
  provider: Provider
  projectPath: string
  sessionId?: string
  active?: boolean
}

export type ChangeKind = 'projects' | 'sessions' | 'settings'

export interface ChangeEvent {
  kind: ChangeKind
}

export interface SearchHit {
  type: 'project' | 'session'
  project: Project
  session?: Session
  /** Text snippet that matched. */
  snippet?: string
}

export interface Settings {
  defaultProvider: Provider
  /** Built-in adapters hidden from active provider choices and history scans. */
  disabledBuiltInProviders?: BuiltInProvider[]
  customShell?: string
  /** Shell-style args for interactive shell panes. Defaults to "-l". */
  shellArgs?: string
  hideInactiveAfterDays: 0 | 30 | 90 | 365
  showArchivedSessions: boolean
  accentColor: 'coral' | 'amber' | 'orange' | 'violet' | 'teal' | 'rose'
  terminalFont: string
  terminalFontSize: 11 | 12 | 13 | 14 | 15 | 16
  /** Built-in terminal color scheme id (see terminal-themes.ts). Defaults to
   *  'shellsight'. */
  terminalTheme?: string
  /** Terminal scrollback lines kept per pane. Larger values use more memory. */
  terminalScrollback?: number
  /** Max output buffered while a pane is inactive, in KB. Older inactive output
   *  is dropped after this cap and a notice is shown when the pane is reopened. */
  inactivePaneBufferKb?: number
  /** Batch terminal writes to animation frames. Smoother under heavy output,
   *  with up to one-frame display latency. */
  batchTerminalWrites?: boolean
  /** Keep scanning inactive panes for approval/input prompts. More responsive
   *  sidebar waiting dots, but higher CPU when many panes are open. */
  scanInactivePanesForPrompts?: boolean
  /** Window zoom factor (1 = 100%), same as Ctrl/Cmd +/-. Snapped to a
   *  discrete step; see src/shared/zoom.ts. Applies to the whole window. */
  zoomFactor?: number
  claudeBin?: string
  codexBin?: string
  opencodeBin?: string
  kiloBin?: string
  /** Extra CLI flags inserted after the binary on launch, e.g.
   *  "--dangerously-skip-permissions --model opus". Tokenized shell-style
   *  (quotes respected). Applied to interactive (TUI) launches. */
  claudeArgs?: string
  codexArgs?: string
  opencodeArgs?: string
  kiloArgs?: string
  /** Sidebar width in px; persisted across launches. */
  sidebarWidth?: number
  /** Whether the project sidebar is collapsed. */
  sidebarCollapsed?: boolean
  /** Dark overlay opacity for the frosted sidebar tint (0–1). */
  sidebarTintOpacity?: number
  /** Whether the project explorer is visible. */
  explorerVisible?: boolean
  /** Project explorer width in px; persisted across launches. */
  explorerWidth?: number
  /** Max sessions shown per project before the "Show N more" toggle (1–100). */
  sessionListLimit?: number
  /** Ask before moving selected sessions to Junk. Recoverable deletes default
   *  to no prompt; permanent purge remains automatic after the retention window. */
  confirmSessionDelete?: boolean
  /** Unix ms, stamped once on first run. Sessions with no explicit readAt
   *  default to this, so pre-existing sessions count as read and only activity
   *  after first run shows the unread dot. Internal — not user-configurable. */
  unreadBaseline?: number
}

export const DEFAULT_SETTINGS: Settings = {
  defaultProvider: 'claude',
  hideInactiveAfterDays: 0,
  showArchivedSessions: false,
  accentColor: 'coral',
  terminalFont: 'JetBrains Mono',
  terminalFontSize: 14,
  terminalTheme: 'shellsight',
  terminalScrollback: 3000,
  inactivePaneBufferKb: 500,
  batchTerminalWrites: true,
  scanInactivePanesForPrompts: false,
  zoomFactor: 1,
  sidebarTintOpacity: 0.22,
  sessionListLimit: 6,
  // Default ON: a click seeds the keyboard cursor, so a stray Backspace
  // would otherwise junk the session with zero feedback.
  confirmSessionDelete: true,
}

// ---- Schedules --------------------------------------------------------

export interface Schedule {
  id: string
  name: string
  prompt: string
  projectPath: string
  provider: Provider
  /** Fire every N minutes. */
  intervalMinutes: number
  enabled: boolean
  /** Unix ms — when this schedule last fired. */
  lastRunAt?: number
  /** Unix ms — next planned fire (informational; the runner is the source of truth). */
  nextRunAt?: number
  /** Last run's exit code. 0 = success, non-zero = failure. Undefined = never run. */
  lastExitCode?: number
  /** Tail of stderr from the last failed run (truncated). */
  lastError?: string
  /**
   * Provider session id reused across runs so the automation keeps building on
   * one conversation instead of starting a fresh chat every time. Assigned on
   * the first successful run; cleared if a later resume fails (session gone).
   */
  sessionId?: string
  createdAt: number
}

export interface ScheduleRuntimeEvent {
  id: string
  status: 'started' | 'skipped' | 'completed'
  message?: string
}

export interface ConfirmOptions {
  title?: string
  message: string
  detail?: string
  confirmLabel?: string
  destructive?: boolean
}

export interface ProjectFileEntry {
  name: string
  relativePath: string
  kind: 'directory' | 'file' | 'symlink'
}

export interface ProjectDirectoryListing {
  relativePath: string
  entries: ProjectFileEntry[]
  truncated: boolean
}

/** Which provider CLIs are resolvable on PATH (or via a configured bin path). */
export interface ProviderAvailability {
  [provider: string]: boolean
}

/** A minimal session reference passed to bulk session operations. */
export interface SessionRefInput {
  provider: Provider
  projectId: string
  sessionId: string
}

export interface ShellSightAPI {
  // System
  getProviderAvailability(): Promise<ProviderAvailability>
  listProviders(): Promise<ProviderDefinition[]>

  // Projects
  listProjects(): Promise<Project[]>
  addProject(path: string): Promise<Project | undefined>
  removeProject(id: string): Promise<void>
  setProjectArchived(id: string, archived: boolean): Promise<void>
  setProjectName(id: string, name: string): Promise<void>
  setProjectExpanded(id: string, expanded: boolean): Promise<void>
  reorderProjects(orderedIds: string[]): Promise<void>
  listProjectDirectory(
    projectPath: string,
    relativePath?: string,
  ): Promise<ProjectDirectoryListing>
  revealProjectItem(projectPath: string, relativePath?: string): Promise<void>
  openProjectItem(projectPath: string, relativePath: string): Promise<void>
  moveProjectItem(
    projectPath: string,
    sourceRelativePath: string,
    targetDirectoryRelativePath?: string,
  ): Promise<void>
  moveProjectItems(
    projectPath: string,
    sourceRelativePaths: string[],
    targetDirectoryRelativePath?: string,
  ): Promise<void>
  createProjectItem(
    projectPath: string,
    targetDirectoryRelativePath: string,
    name: string,
    kind: 'file' | 'directory',
  ): Promise<string>
  renameProjectItem(
    projectPath: string,
    sourceRelativePath: string,
    name: string,
  ): Promise<string>
  duplicateProjectItems(
    projectPath: string,
    sourceRelativePaths: string[],
    targetDirectoryRelativePath?: string,
  ): Promise<string[]>
  /** Copy items from anywhere on disk (e.g. files dragged in from Finder) into
   *  a project directory. Returns the new items' relative paths. */
  importProjectItems(
    projectPath: string,
    sourceAbsolutePaths: string[],
    targetDirectoryRelativePath?: string,
  ): Promise<string[]>
  trashProjectItems(projectPath: string, sourceRelativePaths: string[]): Promise<void>
  copyProjectPaths(projectPath: string, sourceRelativePaths: string[], absolute: boolean): Promise<void>
  quickLookProjectItem(projectPath: string, relativePath: string): Promise<void>
  openProjectItemWith(projectPath: string, relativePath: string): Promise<void>

  // Sessions
  listSessions(projectId: string): Promise<Session[]>
  createShellSession(projectId: string): Promise<Session>
  setSessionArchived(
    provider: Provider,
    sessionId: string,
    archived: boolean,
  ): Promise<void>
  setSessionTitle(
    provider: Provider,
    sessionId: string,
    title: string,
  ): Promise<void>
  /** Auto-title a shell session from a command the user ran. No-op unless the
   *  session is still auto-titled (the user hasn't renamed it). */
  autoTitleSession(
    provider: Provider,
    sessionId: string,
    command: string,
  ): Promise<void>
  /** Mark a session read (true) or unread (false). */
  setSessionRead(
    provider: Provider,
    sessionId: string,
    read: boolean,
  ): Promise<void>
  deleteSession(provider: Provider, sessionId: string): Promise<void>
  /** Archive or unarchive many sessions in a single round-trip. */
  bulkSetSessionArchived(
    refs: SessionRefInput[],
    archived: boolean,
  ): Promise<void>
  /** Move many sessions to Junk in a single round-trip. */
  bulkDeleteSessions(refs: SessionRefInput[]): Promise<void>
  /** Restore a session that was moved to Junk. */
  restoreSession(provider: Provider, sessionId: string): Promise<void>
  /** Pin or unpin a session (surfaces it in the sidebar's Pinned section). */
  setSessionPinned(
    provider: Provider,
    sessionId: string,
    pinned: boolean,
  ): Promise<void>
  /** Every pinned session across all projects; scans on demand. */
  listPinnedSessions(): Promise<Session[]>
  /** Every session currently in Junk, including sessions hidden from normal lists. */
  listJunkSessions(): Promise<Session[]>
  /** Claude sessions currently running in the background. Empty when the
   *  Claude CLI is missing, disabled, or too old to report them. */
  listClaudeBackgroundSessions(): Promise<ClaudeBackgroundSession[]>
  /** Stop a background Claude session; its conversation is kept. */
  stopClaudeBackgroundSession(sessionId: string): Promise<void>

  // Custom providers
  listCustomProviders(): Promise<CustomProvider[]>
  saveCustomProvider(provider: CustomProvider): Promise<CustomProvider>
  deleteCustomProvider(id: string): Promise<void>

  // Search
  search(query: string, deep?: boolean): Promise<SearchHit[]>

  // Workspace
  getWorkspace(): Promise<WorkspacePane[]>
  setWorkspace(panes: WorkspacePane[]): Promise<void>

  // Settings
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>

  // Schedules
  listSchedules(): Promise<Schedule[]>
  saveSchedule(schedule: Schedule): Promise<Schedule>
  deleteSchedule(id: string): Promise<void>
  runScheduleNow(id: string): Promise<void>
  onScheduleRuntime(handler: (e: ScheduleRuntimeEvent) => void): () => void

  // Updates
  onUpdateAvailable(handler: (v: { version: string }) => void): () => void
  onUpdateDownloaded(handler: (v: { version: string }) => void): () => void

  // Pty
  ptyStart(opts: PtyStartOptions): Promise<PtyStarted>
  ptyWrite(paneId: string, data: string): void
  ptyResize(paneId: string, cols: number, rows: number): void
  ptyKill(paneId: string): void

  // Events
  onPtyData(handler: (e: PtyData) => void): () => void
  onPtyExit(handler: (e: PtyExit) => void): () => void
  onPtyCommand(handler: (e: PtyCommand) => void): () => void
  onPtyActivity(handler: (e: PtyActivity) => void): () => void
  onPaneFocusRequested(handler: (e: { paneId: string }) => void): () => void
  onChange(handler: (e: ChangeEvent) => void): () => void

  // Notifications
  notifyPaneAttention(paneId: string, title: string, body: string): void

  // OS bridges
  getPathForFile(file: unknown): string
  pickFolder(): Promise<string | null>
  revealInFinder(path: string): Promise<void>
  /** Reveal any existing filesystem path (or `file://` URL) in Finder. */
  revealPath(target: string): Promise<void>
  /** Resolve a bare filename or subdirectory-relative path printed in a terminal
   *  against the session's project (searching for it) and reveal the best match.
   *  Resolves to true when a match was found and revealed. */
  revealTerminalPath(projectPath: string, token: string): Promise<boolean>
  /** Open an http(s)/mailto URL in the OS default browser. */
  openExternal(url: string): Promise<void>
  confirm(options: ConfirmOptions): Promise<boolean>
}
