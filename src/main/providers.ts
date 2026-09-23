import type {
  BuiltInProvider,
  CustomProvider,
  Provider,
  ProviderDefinition,
  Settings,
} from '../shared/types.js'
import { tokenizeArgs } from './args.js'
import { listCustomProviders, loadSettings } from './store.js'

export interface SpawnSpec {
  cmd: string
  args: string[]
}

const BUILT_INS: (ProviderDefinition & { id: BuiltInProvider })[] = [
  {
    id: 'claude',
    label: 'Claude',
    builtIn: true,
    supportsSessions: true,
    supportsSchedules: true,
    canDeleteSessions: true,
    iconColor: '#d97757',
  },
  {
    id: 'codex',
    label: 'Codex',
    builtIn: true,
    supportsSessions: true,
    supportsSchedules: true,
    canDeleteSessions: true,
    iconColor: '#7c78f0',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    builtIn: true,
    supportsSessions: true,
    supportsSchedules: true,
    canDeleteSessions: false,
    iconColor: '#e6e8ec',
  },
  {
    id: 'kilo',
    label: 'Kilo Code',
    builtIn: true,
    supportsSessions: true,
    supportsSchedules: true,
    canDeleteSessions: false,
    iconColor: '#f0e68c',
  },
  {
    id: 'shell',
    label: 'Shell',
    builtIn: true,
    supportsSessions: true,
    supportsSchedules: true,
    canDeleteSessions: true,
    iconColor: '#9098a7',
  },
]

export function builtInProviderDefinitions(): ProviderDefinition[] {
  return BUILT_INS
}

export async function listProviderDefinitions(): Promise<ProviderDefinition[]> {
  const [custom, settings] = await Promise.all([
    listCustomProviders(),
    loadSettings(),
  ])
  const disabled = new Set(settings.disabledBuiltInProviders ?? [])
  return [
    ...BUILT_INS.filter((provider) => !disabled.has(provider.id)),
    ...custom.map(customProviderDefinition),
  ]
}

export async function customProviderFor(id: Provider): Promise<CustomProvider | undefined> {
  return (await listCustomProviders()).find((p) => p.id === id)
}

export async function isKnownProvider(provider: Provider): Promise<boolean> {
  const builtIn = BUILT_INS.find((p) => p.id === provider)
  if (builtIn) {
    const settings = await loadSettings()
    return !(settings.disabledBuiltInProviders ?? []).includes(builtIn.id)
  }
  return Boolean(await customProviderFor(provider))
}

export async function spawnSpec(
  provider: Provider,
  resumeSessionId: string | undefined,
  settings: Settings,
  /** Claude only: branch a copy of the resumed session (`--fork-session`). */
  forkSession = false,
): Promise<SpawnSpec> {
  switch (provider) {
    case 'claude': {
      const cmd = settings.claudeBin || 'claude'
      const extra = tokenizeArgs(settings.claudeArgs)
      const base = resumeSessionId
        ? ['--resume', resumeSessionId, ...(forkSession ? ['--fork-session'] : [])]
        : []
      return { cmd, args: [...extra, ...base] }
    }
    case 'codex': {
      const cmd = settings.codexBin || 'codex'
      const extra = tokenizeArgs(settings.codexArgs)
      const base = resumeSessionId ? ['resume', resumeSessionId] : []
      return { cmd, args: [...extra, ...base] }
    }
    case 'opencode': {
      const cmd = settings.opencodeBin || 'opencode'
      const extra = tokenizeArgs(settings.opencodeArgs)
      const base = resumeSessionId ? ['--session', resumeSessionId] : []
      return { cmd, args: [...extra, ...base] }
    }
    case 'kilo': {
      const cmd = settings.kiloBin || 'kilo'
      const extra = tokenizeArgs(settings.kiloArgs)
      const base = resumeSessionId ? ['--session', resumeSessionId] : []
      return { cmd, args: [...extra, ...base] }
    }
    case 'shell': {
      const cmd = settings.customShell || process.env.SHELL || '/bin/zsh'
      return { cmd, args: tokenizeArgs(settings.shellArgs ?? '-l') }
    }
  }

  const custom = await customProviderFor(provider)
  if (!custom) throw new Error(`Unknown provider: ${provider}`)
  const template =
    resumeSessionId && custom.resumeArgs ? custom.resumeArgs : custom.args
  return {
    cmd: custom.command,
    args: renderArgs(template, { sessionId: resumeSessionId ?? '' }),
  }
}

/**
 * Whether a provider can keep one persistent session across scheduled runs.
 * Only Claude exposes the flags (`--session-id` / `--resume`) needed to pin a
 * conversation to an id we control; other providers start fresh each run.
 */
export function scheduleSupportsSession(provider: Provider): boolean {
  return provider === 'claude'
}

export async function scheduleSpawnSpec(
  provider: Provider,
  prompt: string,
  settings: Settings,
  /**
   * When set, keep the run on a single conversation: `isNew` creates the
   * session under our id (`--session-id`), otherwise it resumes (`--resume`).
   */
  session?: { id: string; isNew: boolean },
): Promise<SpawnSpec> {
  switch (provider) {
    case 'claude': {
      const cont = session
        ? session.isNew
          ? ['--session-id', session.id]
          : ['--resume', session.id]
        : []
      return { cmd: settings.claudeBin || 'claude', args: [...cont, '-p', prompt] }
    }
    case 'codex':
      return { cmd: settings.codexBin || 'codex', args: ['exec', prompt] }
    case 'opencode':
      return { cmd: settings.opencodeBin || 'opencode', args: ['run', prompt] }
    case 'kilo':
      return { cmd: settings.kiloBin || 'kilo', args: ['run', prompt] }
    case 'shell':
      return {
        cmd: settings.customShell || process.env.SHELL || '/bin/zsh',
        args: ['-l', '-c', prompt],
      }
  }

  const custom = await customProviderFor(provider)
  if (!custom?.promptArgs) throw new Error(`Provider ${provider} has no schedule command`)
  return {
    cmd: custom.command,
    args: renderArgs(custom.promptArgs, { prompt }),
  }
}

function customProviderDefinition(provider: CustomProvider): ProviderDefinition {
  return {
    id: provider.id,
    label: provider.label,
    builtIn: false,
    supportsSessions: false,
    supportsSchedules: Boolean(provider.promptArgs),
    canDeleteSessions: false,
    iconSvg: provider.iconSvg,
    iconColor: provider.iconColor,
  }
}

// Tokenize the template BEFORE substituting, so whitespace/quotes in the
// value (e.g. a multi-word prompt) stay inside a single argv entry instead
// of being re-split by the tokenizer.
function renderArgs(
  template: string | undefined,
  vars: Record<string, string>,
): string[] {
  if (!template) return []
  return tokenizeArgs(template).map((token) => {
    let out = token
    for (const [key, value] of Object.entries(vars)) {
      out = out.replaceAll(`{{${key}}}`, value)
    }
    return out
  })
}
