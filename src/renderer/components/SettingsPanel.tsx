import { useCallback, useEffect, useState } from 'react'
import type {
  BuiltInProvider,
  CustomProvider,
  Project,
  Provider,
  ProviderDefinition,
  Session,
  Settings,
} from '@shared/types'
import { DEFAULT_ZOOM, ZOOM_STEPS } from '@shared/zoom'
import { api } from '../api'
import {
  TERMINAL_THEMES,
  DEFAULT_TERMINAL_THEME,
} from '../util/terminal-themes'
import { CloseIcon } from './Icons'
import { ProviderIcon, providerLabel } from './ProviderIcon'

interface Props {
  open: boolean
  onClose(): void
  projects: Project[]
  providers: ProviderDefinition[]
  showArchivedProjects: boolean
  showArchivedSessions: boolean
  onToggleArchivedProjects(): void
  onToggleArchivedSessions(): void
  onProjectsChanged(): void | Promise<void>
  onSessionsChanged(projectId: string): void | Promise<void>
}

const ACCENTS: Settings['accentColor'][] = [
  'coral',
  'amber',
  'orange',
  'violet',
  'teal',
  'rose',
]
// First four are bundled via @fontsource (see main.tsx) so they always render;
// Menlo is a macOS system font. Keep the labels matching the @font-face family
// names exactly, or the CSS fallback chain silently swaps in Menlo.
const FONTS = [
  'JetBrains Mono',
  'Fira Code',
  'IBM Plex Mono',
  'Source Code Pro',
  'Menlo',
]
const SIZES: Settings['terminalFontSize'][] = [11, 12, 13, 14, 15, 16]
const HIDE_DAYS: Settings['hideInactiveAfterDays'][] = [0, 30, 90, 365]
const DEFAULT_SIDEBAR_TINT = 0.22
const DEFAULT_TERMINAL_SCROLLBACK = 3000
const DEFAULT_INACTIVE_BUFFER_KB = 500

const PROVIDER_TEMPLATES: CustomProvider[] = [
  {
    id: 'claude-like',
    label: 'Claude Code style',
    command: 'claude',
    args: '',
    resumeArgs: '--resume {{sessionId}}',
    promptArgs: '-p {{prompt}}',
    iconColor: '#d97757',
  },
  {
    id: 'codex-like',
    label: 'Codex style',
    command: 'codex',
    args: '',
    resumeArgs: 'resume {{sessionId}}',
    promptArgs: 'exec {{prompt}}',
    iconColor: '#7c78f0',
  },
  {
    id: 'opencode-like',
    label: 'OpenCode style',
    command: 'opencode',
    args: '',
    resumeArgs: '--session {{sessionId}}',
    promptArgs: 'run {{prompt}}',
    iconColor: '#e6e8ec',
  },
  {
    id: 'kilo-like',
    label: 'Kilo Code style',
    command: 'kilo',
    args: '',
    resumeArgs: '--session {{sessionId}}',
    promptArgs: 'run {{prompt}}',
    iconColor: '#f0e68c',
  },
  {
    id: 'shell-like',
    label: 'Shell command style',
    command: '/bin/zsh',
    args: '-l',
    promptArgs: '-l -c {{prompt}}',
    iconColor: '#9098a7',
  },
]

type SettingsTab =
  | 'general'
  | 'archivedFolders'
  | 'archivedSessions'
  | 'junkSessions'
  | 'appearance'
  | 'providers'
  | 'data'
  | 'about'

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'archivedFolders', label: 'Archived folders' },
  { id: 'archivedSessions', label: 'Archived sessions' },
  { id: 'junkSessions', label: 'Junk sessions' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'providers', label: 'Providers' },
  { id: 'data', label: 'Data' },
  { id: 'about', label: 'About' },
]

interface ArchivedSession extends Session {
  projectName: string
  projectPath: string
}

interface JunkSession extends Session {
  projectName: string
  projectPath: string
}

export function SettingsPanel({
  open,
  onClose,
  projects,
  providers,
  showArchivedProjects,
  showArchivedSessions,
  onToggleArchivedProjects,
  onToggleArchivedSessions,
  onProjectsChanged,
  onSessionsChanged,
}: Props) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [tab, setTab] = useState<SettingsTab>('general')
  const [archivedSessions, setArchivedSessions] = useState<ArchivedSession[]>(
    [],
  )
  const [junkSessions, setJunkSessions] = useState<JunkSession[]>([])
  const [loadingArchivedSessions, setLoadingArchivedSessions] = useState(false)
  const [loadingJunkSessions, setLoadingJunkSessions] = useState(false)
  const [customProviders, setCustomProviders] = useState<CustomProvider[]>([])
  const [providerTemplatesOpen, setProviderTemplatesOpen] = useState(true)
  const [providerListOpen, setProviderListOpen] = useState(true)
  const [providerEditorOpen, setProviderEditorOpen] = useState(false)
  const [providerDraft, setProviderDraft] = useState<CustomProvider>({
    id: '',
    label: '',
    command: '',
  })

  useEffect(() => {
    if (open) {
      void api
        .getSettings()
        .then(setSettings)
        .catch((err) => console.error('[settings] load settings failed:', err))
      void api
        .listCustomProviders()
        .then(setCustomProviders)
        .catch((err) =>
          console.error('[settings] load custom providers failed:', err),
        )
    }
  }, [open])

  // Keep settings in sync with changes made outside this panel — e.g. the
  // View-menu zoom shortcuts (Cmd/Ctrl +/-) broadcast a settings change, so the
  // Window-zoom dropdown reflects the new level while the panel is open.
  useEffect(() => {
    if (!open) return
    return api.onChange((evt) => {
      if (evt.kind === 'settings') {
        void api
          .getSettings()
          .then(setSettings)
          .catch((err) =>
            console.error('[settings] refresh settings failed:', err),
          )
      }
    })
  }, [open])

  const loadArchivedSessions = useCallback(async () => {
    setLoadingArchivedSessions(true)
    try {
      const byProject = await Promise.all(
        projects.map(async (project) => {
          const sessions = await api.listSessions(project.id)
          return sessions
            .filter((session) => session.archived)
            .map((session) => ({
              ...session,
              projectName: project.name,
              projectPath: project.path,
            }))
        }),
      )
      setArchivedSessions(
        byProject.flat().sort((a, b) => b.updatedAt - a.updatedAt),
      )
    } catch (err) {
      console.error('[settings] load archived sessions failed:', err)
      setArchivedSessions([])
    } finally {
      setLoadingArchivedSessions(false)
    }
  }, [projects])

  const loadJunkSessions = useCallback(async () => {
    setLoadingJunkSessions(true)
    try {
      const projectNames = new Map(projects.map((p) => [p.id, p.name]))
      const sessions = await api.listJunkSessions()
      setJunkSessions(
        sessions.map((session) => ({
          ...session,
          projectName: projectNames.get(session.projectId) ?? session.projectId,
          projectPath: session.projectId,
        })),
      )
    } catch (err) {
      console.error('[settings] load junk sessions failed:', err)
      setJunkSessions([])
    } finally {
      setLoadingJunkSessions(false)
    }
  }, [projects])

  useEffect(() => {
    if (open && tab === 'archivedSessions') {
      void loadArchivedSessions()
    }
  }, [loadArchivedSessions, open, tab])

  useEffect(() => {
    if (open && tab === 'junkSessions') {
      void loadJunkSessions()
    }
  }, [loadJunkSessions, open, tab])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open || !settings) return null

  const patch = async (p: Partial<Settings>) => {
    const next = await api.setSettings(p)
    setSettings(next)
    if (next.sidebarTintOpacity != null) {
      document.documentElement.style.setProperty(
        '--glass-sidebar-tint-opacity',
        String(next.sidebarTintOpacity),
      )
    }
  }

  const archivedProjects = projects.filter((p) => p.archived)

  const unarchiveProject = async (project: Project) => {
    await api.setProjectArchived(project.id, false)
    await onProjectsChanged()
  }

  const unarchiveSession = async (session: ArchivedSession) => {
    await api.setSessionArchived(session.provider, session.id, false)
    await onSessionsChanged(session.projectId)
    await loadArchivedSessions()
  }

  const restoreSession = async (session: JunkSession) => {
    await api.restoreSession(session.provider, session.id)
    await onSessionsChanged(session.projectId)
    await onProjectsChanged()
    await loadJunkSessions()
  }

  const builtInCommandValue = (id: CustomProvider['command']): string => {
    if (id === 'claude') return settings.claudeBin ?? ''
    if (id === 'codex') return settings.codexBin ?? ''
    if (id === 'opencode') return settings.opencodeBin ?? ''
    if (id === 'kilo') return settings.kiloBin ?? ''
    if (id === '/bin/zsh') return settings.customShell ?? ''
    return ''
  }

  const builtInArgsValue = (id: CustomProvider['command']): string => {
    if (id === 'claude') return settings.claudeArgs ?? ''
    if (id === 'codex') return settings.codexArgs ?? ''
    if (id === 'opencode') return settings.opencodeArgs ?? ''
    if (id === 'kilo') return settings.kiloArgs ?? ''
    if (id === '/bin/zsh') return settings.shellArgs ?? ''
    return ''
  }

  const effectiveBuiltInArgs = (
    provider: CustomProvider,
    baseArgs: string | undefined,
  ): string => {
    const flags = builtInArgsValue(provider.command)
    if (provider.command === '/bin/zsh') return flags || baseArgs || '(none)'
    return [flags, baseArgs].filter(Boolean).join(' ') || '(none)'
  }

  const patchBuiltInCommand = (
    id: CustomProvider['command'],
    value: string,
  ) => {
    const next = value || undefined
    if (id === 'claude') void patch({ claudeBin: next })
    else if (id === 'codex') void patch({ codexBin: next })
    else if (id === 'opencode') void patch({ opencodeBin: next })
    else if (id === 'kilo') void patch({ kiloBin: next })
    else if (id === '/bin/zsh') void patch({ customShell: next })
  }

  const patchBuiltInArgs = (id: CustomProvider['command'], value: string) => {
    const next = value || undefined
    if (id === 'claude') void patch({ claudeArgs: next })
    else if (id === 'codex') void patch({ codexArgs: next })
    else if (id === 'opencode') void patch({ opencodeArgs: next })
    else if (id === 'kilo') void patch({ kiloArgs: next })
    else if (id === '/bin/zsh') void patch({ shellArgs: next })
  }

  const builtInId = (command: CustomProvider['command']): BuiltInProvider => {
    if (command === 'claude') return 'claude'
    if (command === 'codex') return 'codex'
    if (command === 'opencode') return 'opencode'
    if (command === 'kilo') return 'kilo'
    return 'shell'
  }

  const disabledBuiltIns = new Set(settings.disabledBuiltInProviders ?? [])
  const activeBuiltInTemplates = PROVIDER_TEMPLATES.filter(
    (provider) => !disabledBuiltIns.has(builtInId(provider.command)),
  )
  const disabledBuiltInTemplates = PROVIDER_TEMPLATES.filter((provider) =>
    disabledBuiltIns.has(builtInId(provider.command)),
  )

  const disableBuiltIn = async (provider: CustomProvider) => {
    const id = builtInId(provider.command)
    const disabledBuiltInProviders = Array.from(
      new Set([...(settings.disabledBuiltInProviders ?? []), id]),
    )
    const fallback = providers.find((candidate) => candidate.id !== id)?.id
    await patch({
      disabledBuiltInProviders,
      ...(settings.defaultProvider === id && fallback
        ? { defaultProvider: fallback }
        : {}),
    })
  }

  const enableBuiltIn = async (provider: CustomProvider) => {
    const id = builtInId(provider.command)
    await patch({
      disabledBuiltInProviders: (settings.disabledBuiltInProviders ?? []).filter(
        (candidate) => candidate !== id,
      ),
    })
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="settings-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="settings-close" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-tabs" aria-label="Settings sections">
            {SETTINGS_TABS.map((item) => (
              <button
                key={item.id}
                className={tab === item.id ? 'active' : ''}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="settings-body">
            {tab === 'general' && (
              <Section title="General">
                <Row label="Default new-session provider">
                  <select
                    value={settings.defaultProvider}
                    onChange={(e) =>
                      patch({ defaultProvider: e.target.value as Provider })
                    }
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {providerLabel(p.id)}
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Custom shell">
                  <input
                    type="text"
                    placeholder="$SHELL"
                    value={settings.customShell ?? ''}
                    onChange={(e) =>
                      patch({ customShell: e.target.value || undefined })
                    }
                  />
                </Row>

                <Row label="Hide projects inactive for">
                  <select
                    value={settings.hideInactiveAfterDays}
                    onChange={(e) =>
                      patch({
                        hideInactiveAfterDays: Number(
                          e.target.value,
                        ) as Settings['hideInactiveAfterDays'],
                      })
                    }
                  >
                    {HIDE_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d === 0 ? 'Never' : `${d} days`}
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Sessions shown per project">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={settings.sessionListLimit ?? 6}
                    onChange={(e) => {
                      const n = Math.round(Number(e.target.value))
                      if (!Number.isFinite(n)) return
                      patch({ sessionListLimit: Math.min(100, Math.max(1, n)) })
                    }}
                  />
                </Row>

                <Row label="Confirm before moving sessions to Junk">
                  <input
                    type="checkbox"
                    checked={settings.confirmSessionDelete ?? false}
                    onChange={(e) =>
                      patch({ confirmSessionDelete: e.target.checked })
                    }
                  />
                </Row>
              </Section>
            )}

            {tab === 'archivedFolders' && (
              <Section title="Archived folders">
                <Row label="Show in sidebar">
                  <input
                    type="checkbox"
                    checked={showArchivedProjects}
                    onChange={onToggleArchivedProjects}
                  />
                </Row>
                <Row label="Archived folders">
                  <span className="muted">{archivedProjects.length}</span>
                </Row>
                {archivedProjects.length > 0 && (
                  <ul className="settings-list">
                    {archivedProjects.map((p) => (
                      <li key={p.id} className="settings-list-row">
                        <div className="settings-list-main">
                          <span>{p.name}</span>
                          <span className="muted">{p.path}</span>
                        </div>
                        <button
                          className="reveal"
                          onClick={() => void unarchiveProject(p)}
                        >
                          Unarchive
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {tab === 'archivedSessions' && (
              <Section title="Archived sessions">
                <Row label="Show in sidebar">
                  <input
                    type="checkbox"
                    checked={showArchivedSessions}
                    onChange={onToggleArchivedSessions}
                  />
                </Row>
                <Row label="Show by default">
                  <input
                    type="checkbox"
                    checked={settings.showArchivedSessions}
                    onChange={(e) =>
                      patch({ showArchivedSessions: e.target.checked })
                    }
                  />
                </Row>
                <Row label="Archived sessions">
                  <span className="muted">
                    {loadingArchivedSessions
                      ? 'Loading...'
                      : archivedSessions.length}
                  </span>
                </Row>
                {!loadingArchivedSessions && archivedSessions.length === 0 && (
                  <div className="empty" style={{ padding: '12px 0' }}>
                    No archived sessions.
                  </div>
                )}
                {archivedSessions.length > 0 && (
                  <ul className="settings-list">
                    {archivedSessions.map((s) => (
                      <li
                        key={`${s.provider}:${s.id}`}
                        className="settings-list-row"
                      >
                        <div className="settings-list-main">
                          <span>{s.title}</span>
                          <span className="muted">
                            {s.provider} · {s.projectName}
                          </span>
                        </div>
                        <button
                          className="reveal"
                          onClick={() => void unarchiveSession(s)}
                        >
                          Unarchive
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {tab === 'junkSessions' && (
              <Section title="Junk sessions">
                <Row label="Retention">
                  <span className="muted">30 days</span>
                </Row>
                <Row label="Junk sessions">
                  <span className="muted">
                    {loadingJunkSessions ? 'Loading...' : junkSessions.length}
                  </span>
                </Row>
                {!loadingJunkSessions && junkSessions.length === 0 && (
                  <div className="empty" style={{ padding: '12px 0' }}>
                    No junk sessions.
                  </div>
                )}
                {junkSessions.length > 0 && (
                  <ul className="settings-list">
                    {junkSessions.map((s) => (
                      <li
                        key={`${s.provider}:${s.id}`}
                        className="settings-list-row"
                      >
                        <div className="settings-list-main">
                          <span>{s.title}</span>
                          <span className="muted">
                            {s.provider} · {s.projectName}
                          </span>
                        </div>
                        <button
                          className="reveal"
                          onClick={() => void restoreSession(s)}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {tab === 'appearance' && (
              <Section title="Appearance">
                <Row label="Accent color">
                  <div className="accent-row">
                    {ACCENTS.map((c) => (
                      <button
                        key={c}
                        className={`accent-chip${
                          settings.accentColor === c ? ' selected' : ''
                        } accent-${c}`}
                        onClick={() => patch({ accentColor: c })}
                        title={c}
                      />
                    ))}
                  </div>
                </Row>

                <Row label="Terminal font">
                  <select
                    value={settings.terminalFont}
                    onChange={(e) => patch({ terminalFont: e.target.value })}
                  >
                    {FONTS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Terminal font size">
                  <select
                    value={settings.terminalFontSize}
                    onChange={(e) =>
                      patch({
                        terminalFontSize: Number(
                          e.target.value,
                        ) as Settings['terminalFontSize'],
                      })
                    }
                  >
                    {SIZES.map((s) => (
                      <option key={s} value={s}>
                        {s}pt
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Terminal color scheme">
                  <select
                    value={settings.terminalTheme ?? DEFAULT_TERMINAL_THEME}
                    onChange={(e) => patch({ terminalTheme: e.target.value })}
                  >
                    {TERMINAL_THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Terminal scrollback lines">
                  <input
                    type="number"
                    min={500}
                    max={50000}
                    step={500}
                    value={
                      settings.terminalScrollback ?? DEFAULT_TERMINAL_SCROLLBACK
                    }
                    onChange={(e) => {
                      const n = Math.round(Number(e.target.value))
                      if (!Number.isFinite(n)) return
                      patch({
                        terminalScrollback: Math.min(50000, Math.max(500, n)),
                      })
                    }}
                  />
                </Row>

                <Row label="Inactive pane buffer">
                  <div className="input-with-unit">
                    <input
                      type="number"
                      min={64}
                      max={10240}
                      step={64}
                      value={
                        settings.inactivePaneBufferKb ??
                        DEFAULT_INACTIVE_BUFFER_KB
                      }
                      onChange={(e) => {
                        const n = Math.round(Number(e.target.value))
                        if (!Number.isFinite(n)) return
                        patch({
                          inactivePaneBufferKb: Math.min(
                            10240,
                            Math.max(64, n),
                          ),
                        })
                      }}
                    />
                    <span className="muted">KB</span>
                  </div>
                </Row>

                <Row label="Batch terminal output">
                  <input
                    type="checkbox"
                    checked={settings.batchTerminalWrites ?? true}
                    onChange={(e) =>
                      patch({ batchTerminalWrites: e.target.checked })
                    }
                  />
                </Row>

                <Row label="Scan inactive panes for prompts">
                  <input
                    type="checkbox"
                    checked={settings.scanInactivePanesForPrompts ?? false}
                    onChange={(e) =>
                      patch({
                        scanInactivePanesForPrompts: e.target.checked,
                      })
                    }
                  />
                </Row>

                <Row label="Window zoom">
                  <select
                    value={settings.zoomFactor ?? DEFAULT_ZOOM}
                    onChange={(e) =>
                      patch({ zoomFactor: Number(e.target.value) })
                    }
                  >
                    {ZOOM_STEPS.map((z) => (
                      <option key={z} value={z}>
                        {Math.round(z * 100)}%
                      </option>
                    ))}
                  </select>
                </Row>

                <Row label="Left pane background tint">
                  <div className="slider-control">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(
                        (settings.sidebarTintOpacity ?? DEFAULT_SIDEBAR_TINT) *
                          100,
                      )}
                      onChange={(e) =>
                        patch({ sidebarTintOpacity: Number(e.target.value) / 100 })
                      }
                    />
                    <span className="slider-value">
                      {Math.round(
                        (settings.sidebarTintOpacity ?? DEFAULT_SIDEBAR_TINT) *
                          100,
                      )}
                      %
                    </span>
                  </div>
                </Row>
              </Section>
            )}

            {tab === 'providers' && (
              <>
              <Section
                title="Built-in provider commands"
                collapsible
                collapsed={!providerTemplatesOpen}
                onToggle={() => setProviderTemplatesOpen((v) => !v)}
              >
                <div className="provider-template-list">
                  {activeBuiltInTemplates.map((provider) => (
                    <div className="provider-template-row" key={provider.id}>
                      <ProviderIcon
                        provider={builtInId(provider.command)}
                        size={14}
                      />
                      <div className="provider-template-main">
                        <span>{provider.label}</span>
                        <input
                          type="text"
                          placeholder={provider.command}
                          value={builtInCommandValue(provider.command)}
                          onChange={(e) =>
                            patchBuiltInCommand(provider.command, e.target.value)
                          }
                        />
                      </div>
                      <div className="provider-template-meta">
                        <span>
                          flags:{' '}
                          <input
                            type="text"
                            placeholder={
                              provider.command === 'claude'
                                ? '--dangerously-skip-permissions'
                                : provider.command === '/bin/zsh'
                                  ? '-l'
                                  : 'extra launch flags'
                            }
                            value={builtInArgsValue(provider.command)}
                            onChange={(e) =>
                              patchBuiltInArgs(provider.command, e.target.value)
                            }
                          />
                        </span>
                        <span>
                          new:{' '}
                          <code>
                            {effectiveBuiltInArgs(provider, provider.args)}
                          </code>
                        </span>
                        <span>
                          resume:{' '}
                          <code>
                            {provider.resumeArgs
                              ? effectiveBuiltInArgs(provider, provider.resumeArgs)
                              : '(not supported)'}
                          </code>
                        </span>
                        <span>
                          schedule:{' '}
                          <code>{provider.promptArgs || '(not supported)'}</code>
                        </span>
                      </div>
                      <button
                        className="reveal"
                        onClick={() => {
                          setProviderDraft({
                            ...provider,
                            id: '',
                            label: '',
                          })
                          setProviderEditorOpen(true)
                        }}
                      >
                        Use as template
                      </button>
                      <button
                        className="danger-text"
                        onClick={() => void disableBuiltIn(provider)}
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
                <p className="settings-hint">
                  Command overrides replace the binary path. Flags are inserted
                  after the binary for interactive launches, before resume args.
                  Use templates as starting points for similar CLIs.
                </p>
                {disabledBuiltInTemplates.length > 0 && (
                  <div className="disabled-provider-list">
                    <span className="settings-label">Deleted built-ins</span>
                    {disabledBuiltInTemplates.map((provider) => (
                      <div
                        className="disabled-provider-row"
                        key={provider.command}
                      >
                        <ProviderIcon
                          provider={builtInId(provider.command)}
                          size={14}
                        />
                        <span>{provider.label}</span>
                        <button
                          className="reveal"
                          onClick={() => void enableBuiltIn(provider)}
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              <Section
                title="Custom providers"
                collapsible
                collapsed={!providerListOpen}
                onToggle={() => setProviderListOpen((v) => !v)}
              >
                <Row label="Existing">
                  <div className="custom-provider-list">
                    {customProviders.length === 0 ? (
                      <span className="muted">None</span>
                    ) : (
                      customProviders.map((provider) => (
                        <div className="custom-provider-row" key={provider.id}>
                          <ProviderIcon provider={provider.id} size={14} />
                          <span>{provider.label}</span>
                          <span className="muted">{provider.command}</span>
                          <button
                            className="reveal"
                            onClick={() => {
                              setProviderDraft(provider)
                              setProviderEditorOpen(true)
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="danger-text"
                            onClick={async () => {
                              await api.deleteCustomProvider(provider.id)
                              setCustomProviders(await api.listCustomProviders())
                              await onProjectsChanged()
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </Row>
              </Section>

              <Section
                title="Provider editor"
                collapsible
                collapsed={!providerEditorOpen}
                onToggle={() => setProviderEditorOpen((v) => !v)}
              >
                <Row label="ID">
                  <input
                    type="text"
                    placeholder="aider"
                    value={providerDraft.id}
                    onChange={(e) =>
                      setProviderDraft({ ...providerDraft, id: e.target.value })
                    }
                  />
                </Row>
                <Row label="Label">
                  <input
                    type="text"
                    placeholder="Aider"
                    value={providerDraft.label}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        label: e.target.value,
                      })
                    }
                  />
                </Row>
                <Row label="Command">
                  <input
                    type="text"
                    placeholder="aider"
                    value={providerDraft.command}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        command: e.target.value,
                      })
                    }
                  />
                </Row>
                <Row label="New args">
                  <input
                    type="text"
                    placeholder="--model sonnet"
                    value={providerDraft.args ?? ''}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        args: e.target.value || undefined,
                      })
                    }
                  />
                </Row>
                <Row label="Resume args">
                  <input
                    type="text"
                    placeholder="--resume {{sessionId}}"
                    value={providerDraft.resumeArgs ?? ''}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        resumeArgs: e.target.value || undefined,
                      })
                    }
                  />
                </Row>
                <Row label="Schedule args">
                  <input
                    type="text"
                    placeholder="--message {{prompt}}"
                    value={providerDraft.promptArgs ?? ''}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        promptArgs: e.target.value || undefined,
                      })
                    }
                  />
                </Row>
                <Row label="Icon color">
                  <input
                    type="text"
                    placeholder="#79c8c8"
                    value={providerDraft.iconColor ?? ''}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        iconColor: e.target.value || undefined,
                      })
                    }
                  />
                </Row>
                <Row label="SVG icon">
                  <textarea
                    rows={5}
                    placeholder="<svg viewBox=&quot;0 0 24 24&quot;>...</svg>"
                    value={providerDraft.iconSvg ?? ''}
                    onChange={(e) =>
                      setProviderDraft({
                        ...providerDraft,
                        iconSvg: e.target.value || undefined,
                      })
                    }
                  />
                </Row>
                <div className="settings-actions">
                  <button
                    className="reveal"
                    onClick={async () => {
                      await api.saveCustomProvider(providerDraft)
                      setCustomProviders(await api.listCustomProviders())
                      setProviderDraft({ id: '', label: '', command: '' })
                      await onProjectsChanged()
                    }}
                  >
                    Save provider
                  </button>
                  <button
                    className="clear"
                    onClick={() =>
                      setProviderDraft({ id: '', label: '', command: '' })
                    }
                  >
                    Clear
                  </button>
                </div>
                <p className="settings-hint">
                  Custom providers are launch-first. They can use ShellSight
                  panes, split view, keyboard switching, attention indicators,
                  and notifications; native history indexing requires an adapter.
                </p>
              </Section>
              </>
            )}

            {tab === 'data' && (
              <Section title="Data">
                <Row label="~/.shellsight">
                  <button
                    className="reveal"
                    onClick={() =>
                      api.revealInFinder('~/.shellsight/projects.json')
                    }
                  >
                    Reveal in Finder
                  </button>
                </Row>
                <Row label="~/.claude/projects">
                  <button
                    className="reveal"
                    onClick={() => api.revealInFinder('~/.claude/projects')}
                  >
                    Reveal in Finder
                  </button>
                </Row>
                <Row label="~/.codex/sessions">
                  <button
                    className="reveal"
                    onClick={() => api.revealInFinder('~/.codex/sessions')}
                  >
                    Reveal in Finder
                  </button>
                </Row>
                <Row label="~/.local/share/opencode">
                  <button
                    className="reveal"
                    onClick={() =>
                      api.revealInFinder('~/.local/share/opencode/opencode.db')
                    }
                  >
                    Reveal in Finder
                  </button>
                </Row>
              </Section>
            )}

            {tab === 'about' && (
              <Section title="About">
                <Row label="Version">
                  <span className="muted">ShellSight v{__APP_VERSION__}</span>
                </Row>
                <Row label="License">
                  <span className="muted">MIT</span>
                </Row>
              </Section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Section({
  title,
  children,
  collapsible,
  collapsed,
  onToggle,
}: {
  title: string
  children: React.ReactNode
  collapsible?: boolean
  collapsed?: boolean
  onToggle?: () => void
}) {
  return (
    <div className="settings-section">
      <div
        className={`settings-section-title${collapsible ? ' clickable' : ''}`}
        onClick={collapsible ? onToggle : undefined}
      >
        {collapsible && <span>{collapsed ? '▸' : '▾'}</span>}
        <span>{title}</span>
      </div>
      {(!collapsible || !collapsed) && (
        <div className="settings-section-body">{children}</div>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="settings-row">
      <label className="settings-label">{label}</label>
      <div className="settings-control">{children}</div>
    </div>
  )
}
