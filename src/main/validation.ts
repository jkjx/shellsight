import type {
  BuiltInProvider,
  PtyStartOptions,
  Schedule,
  Settings,
  WorkspacePane,
} from '../shared/types.js'
import { isSafeSessionId } from './ids.js'
import { normalizeProviderId } from './store.js'
import { snapZoom } from '../shared/zoom.js'

const ACCENTS = new Set<Settings['accentColor']>([
  'coral',
  'amber',
  'orange',
  'violet',
  'teal',
  'rose',
])
const FONT_SIZES = new Set<Settings['terminalFontSize']>([
  11, 12, 13, 14, 15, 16,
])
const HIDE_DAYS = new Set<Settings['hideInactiveAfterDays']>([
  0, 30, 90, 365,
])
const BUILT_IN_PROVIDERS = new Set<BuiltInProvider>([
  'claude',
  'codex',
  'opencode',
  'kilo',
  'shell',
])
// Mirrors TERMINAL_THEMES in src/renderer/util/terminal-themes.ts.
const TERMINAL_THEME_IDS = new Set([
  'shellsight',
  'dracula',
  'nord',
  'gruvbox-dark',
  'solarized-dark',
  'solarized-light',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(
  input: Record<string, unknown>,
  key: string,
  opts: { required?: boolean; max?: number; trim?: boolean } = {},
): string | undefined {
  const value = input[key]
  if (value == null) {
    if (opts.required) throw new Error(`${key} is required`)
    return undefined
  }
  if (typeof value !== 'string') throw new Error(`${key} must be a string`)
  const out = opts.trim === false ? value : value.trim()
  if (opts.required && !out) throw new Error(`${key} is required`)
  if (opts.max && out.length > opts.max)
    throw new Error(`${key} must be at most ${opts.max} characters`)
  return out || undefined
}

function numberField(
  input: Record<string, unknown>,
  key: string,
  opts: { integer?: boolean; min?: number; max?: number } = {},
): number | undefined {
  const value = input[key]
  if (value == null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${key} must be a finite number`)
  if (opts.integer && !Number.isInteger(value))
    throw new Error(`${key} must be an integer`)
  if (opts.min != null && value < opts.min)
    throw new Error(`${key} must be >= ${opts.min}`)
  if (opts.max != null && value > opts.max)
    throw new Error(`${key} must be <= ${opts.max}`)
  return value
}

function booleanField(
  input: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = input[key]
  if (value == null) return undefined
  if (typeof value !== 'boolean') throw new Error(`${key} must be a boolean`)
  return value
}

function providerField(
  input: Record<string, unknown>,
  key: string,
): string {
  const raw = stringField(input, key, { required: true, max: 40 })
  const normalized = normalizeProviderId(raw ?? '')
  if (!normalized || normalized !== raw) throw new Error(`${key} is invalid`)
  return normalized
}

function stringArray(value: unknown, key: string, maxItems = 100): string[] {
  if (value == null) return []
  if (!Array.isArray(value)) throw new Error(`${key} must be an array`)
  if (value.length > maxItems)
    throw new Error(`${key} must have at most ${maxItems} items`)
  return value.map((item, i) => {
    if (typeof item !== 'string') throw new Error(`${key}[${i}] must be a string`)
    if (item.length > 2000)
      throw new Error(`${key}[${i}] must be at most 2000 characters`)
    return item
  })
}

export function validateSettingsPatch(input: unknown): Partial<Settings> {
  if (!isRecord(input)) throw new Error('settings patch must be an object')
  const patch: Partial<Settings> = {}

  if (input.defaultProvider != null)
    patch.defaultProvider = providerField(input, 'defaultProvider')
  if (input.disabledBuiltInProviders != null) {
    const providers = stringArray(
      input.disabledBuiltInProviders,
      'disabledBuiltInProviders',
      5,
    )
    for (const provider of providers) {
      if (!BUILT_IN_PROVIDERS.has(provider as BuiltInProvider))
        throw new Error('disabledBuiltInProviders contains an invalid provider')
    }
    patch.disabledBuiltInProviders = Array.from(
      new Set(providers as BuiltInProvider[]),
    )
  }
  for (const key of [
    'customShell',
    'claudeBin',
    'codexBin',
    'opencodeBin',
    'kiloBin',
  ] as const) {
    if (key in input) patch[key] = stringField(input, key, { max: 2000 })
  }
  for (const key of [
    'shellArgs',
    'claudeArgs',
    'codexArgs',
    'opencodeArgs',
    'kiloArgs',
  ] as const) {
    if (key in input) patch[key] = stringField(input, key, { max: 8000 })
  }
  if (input.hideInactiveAfterDays != null) {
    const n = numberField(input, 'hideInactiveAfterDays', { integer: true })
    if (!HIDE_DAYS.has(n as Settings['hideInactiveAfterDays']))
      throw new Error('hideInactiveAfterDays is invalid')
    patch.hideInactiveAfterDays = n as Settings['hideInactiveAfterDays']
  }
  if (input.showArchivedSessions != null)
    patch.showArchivedSessions = booleanField(input, 'showArchivedSessions')
  if (input.accentColor != null) {
    const accent = stringField(input, 'accentColor', { required: true, max: 20 })
    if (!ACCENTS.has(accent as Settings['accentColor']))
      throw new Error('accentColor is invalid')
    patch.accentColor = accent as Settings['accentColor']
  }
  if (input.terminalFont != null)
    patch.terminalFont = stringField(input, 'terminalFont', {
      required: true,
      max: 120,
    })
  if (input.terminalTheme != null) {
    const theme = stringField(input, 'terminalTheme', {
      required: true,
      max: 40,
    })
    if (!TERMINAL_THEME_IDS.has(theme!))
      throw new Error('terminalTheme is invalid')
    patch.terminalTheme = theme
  }
  if (input.terminalFontSize != null) {
    const n = numberField(input, 'terminalFontSize', { integer: true })
    if (!FONT_SIZES.has(n as Settings['terminalFontSize']))
      throw new Error('terminalFontSize is invalid')
    patch.terminalFontSize = n as Settings['terminalFontSize']
  }
  if (input.terminalScrollback != null)
    patch.terminalScrollback = numberField(input, 'terminalScrollback', {
      integer: true,
      min: 500,
      max: 50000,
    })
  if (input.inactivePaneBufferKb != null)
    patch.inactivePaneBufferKb = numberField(input, 'inactivePaneBufferKb', {
      integer: true,
      min: 64,
      max: 10240,
    })
  if (input.batchTerminalWrites != null)
    patch.batchTerminalWrites = booleanField(input, 'batchTerminalWrites')
  if (input.scanInactivePanesForPrompts != null)
    patch.scanInactivePanesForPrompts = booleanField(
      input,
      'scanInactivePanesForPrompts',
    )
  if (input.zoomFactor != null) {
    const n = numberField(input, 'zoomFactor') as number
    patch.zoomFactor = snapZoom(n)
  }
  if (input.sidebarWidth != null)
    patch.sidebarWidth = numberField(input, 'sidebarWidth', {
      integer: true,
      min: 200,
      max: 520,
    })
  if (input.sidebarCollapsed != null)
    patch.sidebarCollapsed = booleanField(input, 'sidebarCollapsed')
  if (input.sidebarTintOpacity != null)
    patch.sidebarTintOpacity = numberField(input, 'sidebarTintOpacity', {
      min: 0,
      max: 1,
    })
  if (input.explorerVisible != null)
    patch.explorerVisible = booleanField(input, 'explorerVisible')
  if (input.explorerWidth != null)
    patch.explorerWidth = numberField(input, 'explorerWidth', {
      integer: true,
      min: 220,
      max: 520,
    })
  if (input.unreadBaseline != null)
    patch.unreadBaseline = numberField(input, 'unreadBaseline', {
      integer: true,
      min: 0,
    })
  if (input.sessionListLimit != null)
    patch.sessionListLimit = numberField(input, 'sessionListLimit', {
      integer: true,
      min: 1,
      max: 100,
    })
  if (input.confirmSessionDelete != null)
    patch.confirmSessionDelete = booleanField(input, 'confirmSessionDelete')

  return patch
}

export function validateWorkspacePanes(input: unknown): WorkspacePane[] {
  if (!Array.isArray(input)) throw new Error('workspace panes must be an array')
  return input.slice(0, 12).map((pane, i) => {
    if (!isRecord(pane)) throw new Error(`workspace pane ${i} must be an object`)
    const provider = providerField(pane, 'provider')
    const projectPath = stringField(pane, 'projectPath', {
      required: true,
      max: 4000,
      trim: false,
    }) as string
    const sessionId = stringField(pane, 'sessionId', { max: 200 })
    if (sessionId && !isSafeSessionId(sessionId))
      throw new Error(`workspace pane ${i} has an invalid sessionId`)
    return {
      provider,
      projectPath,
      sessionId,
      active: Boolean(booleanField(pane, 'active')),
    }
  })
}

export function validatePtyStartOptions(input: unknown): PtyStartOptions {
  if (!isRecord(input)) throw new Error('pty start options must be an object')
  const provider = providerField(input, 'provider')
  const projectPath = stringField(input, 'projectPath', {
    required: true,
    max: 4000,
    trim: false,
  }) as string
  const resumeSessionId = stringField(input, 'resumeSessionId', { max: 200 })
  if (resumeSessionId && !isSafeSessionId(resumeSessionId))
    throw new Error('resumeSessionId is invalid')
  const forkSession = booleanField(input, 'forkSession')
  return {
    provider,
    projectPath,
    resumeSessionId,
    forkSession:
      forkSession && resumeSessionId && provider === 'claude' ? true : undefined,
    cols: numberField(input, 'cols', { integer: true, min: 1, max: 1000 }) ?? 80,
    rows: numberField(input, 'rows', { integer: true, min: 1, max: 300 }) ?? 24,
  }
}

export function validateSchedule(input: unknown): Schedule {
  if (!isRecord(input)) throw new Error('schedule must be an object')
  const id = stringField(input, 'id', { max: 120 })
  if (id && !isSafeSessionId(id)) throw new Error('schedule id is invalid')
  const schedule: Schedule = {
    id: id ?? '',
    name: stringField(input, 'name', { required: true, max: 120 }) as string,
    prompt: stringField(input, 'prompt', {
      required: true,
      max: 50_000,
      trim: false,
    }) as string,
    projectPath: stringField(input, 'projectPath', {
      required: true,
      max: 4000,
      trim: false,
    }) as string,
    provider: providerField(input, 'provider'),
    intervalMinutes: numberField(input, 'intervalMinutes', {
      integer: true,
      min: 1,
      max: 525_600,
    }) as number,
    enabled: booleanField(input, 'enabled') ?? false,
    createdAt:
      numberField(input, 'createdAt', { integer: true, min: 0 }) ?? Date.now(),
  }
  for (const key of ['lastRunAt', 'nextRunAt'] as const) {
    const n = numberField(input, key, { integer: true, min: 0 })
    if (n != null) schedule[key] = n
  }
  const lastExitCode = numberField(input, 'lastExitCode', { integer: true })
  if (lastExitCode != null) schedule.lastExitCode = lastExitCode
  const lastError = stringField(input, 'lastError', { max: 400 })
  if (lastError) schedule.lastError = lastError
  const sessionId = stringField(input, 'sessionId', { max: 120 })
  if (sessionId) {
    if (!isSafeSessionId(sessionId))
      throw new Error('schedule sessionId is invalid')
    schedule.sessionId = sessionId
  }
  return schedule
}
