import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Project,
  Provider,
  ProviderDefinition,
  Schedule,
  ScheduleRuntimeEvent,
} from '@shared/types'
import { api } from '../api'
import { CloseIcon } from './Icons'
import { ProviderIcon, providerLabel } from './ProviderIcon'
import { relativeTime } from '../util/time'

interface Props {
  open: boolean
  onClose(): void
  projects: Project[]
  providers: ProviderDefinition[]
}

function blankSchedule(
  projects: Project[],
  providers: ProviderDefinition[],
): Schedule {
  return {
    id: '',
    name: '',
    prompt: '',
    projectPath: projects[0]?.path ?? '',
    provider: providers.find((p) => p.supportsSchedules)?.id ?? 'shell',
    intervalMinutes: 60,
    enabled: true,
    createdAt: 0,
  }
}

const PRESETS: { label: string; minutes: number }[] = [
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '4h', minutes: 240 },
  { label: '24h', minutes: 1440 },
  { label: 'weekly', minutes: 10080 },
]

export function SchedulesPanel({ open, onClose, projects, providers }: Props) {
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [draft, setDraft] = useState<Schedule | null>(null)
  const [runtime, setRuntime] = useState<Record<string, ScheduleRuntimeEvent>>(
    {},
  )

  const refresh = useCallback(async () => {
    try {
      setSchedules(await api.listSchedules())
    } catch (err) {
      console.error('[schedules] refresh failed:', err)
      setSchedules([])
    }
  }, [])

  useEffect(() => {
    if (open) void refresh()
  }, [open, refresh])

  useEffect(
    () =>
      api.onScheduleRuntime((event) => {
        setRuntime((prev) => ({ ...prev, [event.id]: event }))
        if (event.status === 'completed') void refresh()
      }),
    [refresh],
  )

  // Escape backs out one level: editor first, then the panel.
  const draftRef = useRef(draft)
  draftRef.current = draft
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (draftRef.current) setDraft(null)
      else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const scheduleProviders = providers.filter((p) => p.supportsSchedules)
  const startNew = () => setDraft(blankSchedule(projects, scheduleProviders))
  const startEdit = (s: Schedule) => setDraft({ ...s })

  const onSave = async () => {
    if (!draft) return
    if (!draft.name.trim() || !draft.prompt.trim() || !draft.projectPath) return
    await api.saveSchedule(draft)
    setDraft(null)
    await refresh()
  }
  const onDelete = async (id: string) => {
    if (
      !(await api.confirm({
        message: 'Delete this automation?',
        confirmLabel: 'Delete',
        destructive: true,
      }))
    )
      return
    await api.deleteSchedule(id)
    await refresh()
  }
  const onToggle = async (s: Schedule) => {
    await api.saveSchedule({ ...s, enabled: !s.enabled })
    await refresh()
  }
  const onRunNow = async (s: Schedule) => {
    await api.runScheduleNow(s.id)
    await refresh()
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div
        className="settings-panel schedules-panel"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="settings-header">
          <h2>Automations</h2>
          <button className="settings-close" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="settings-body">
          {!draft ? (
            <>
              <div className="schedule-toolbar">
                <button className="btn-primary" onClick={startNew}>
                  + New automation
                </button>
                <span className="muted">
                  Runs while ShellSight is open. Fires non-interactive provider
                  commands (e.g. <code>claude -p "…"</code>).
                </span>
              </div>
              {schedules.length === 0 ? (
                <div className="empty" style={{ padding: '20px 0' }}>
                  No automations yet.
                </div>
              ) : (
                <ul className="schedule-list">
                  {schedules.map((s) => (
                    <li key={s.id} className="schedule-row">
                      <div className="schedule-row-main">
                        <div className="schedule-name">
                          <ProviderIcon provider={s.provider} size={12} />
                          <span style={{ marginLeft: 6 }}>{s.name}</span>
                          {s.lastRunAt !== undefined &&
                            s.lastExitCode !== undefined && (
                              <span
                                className={`schedule-status-dot ${
                                  s.lastExitCode === 0 ? 'ok' : 'fail'
                                }`}
                                title={
                                  s.lastExitCode === 0
                                    ? 'Last run succeeded'
                                    : `Last run failed (exit ${s.lastExitCode})${
                                        s.lastError ? `\n\n${s.lastError}` : ''
                                      }`
                                }
                              />
                            )}
                          {!s.enabled && (
                            <span
                              className="schedule-tag schedule-tag-disabled"
                              style={{ marginLeft: 8 }}
                            >
                              disabled
                            </span>
                          )}
                          {runtime[s.id]?.status === 'started' && (
                            <span
                              className="schedule-tag"
                              style={{ marginLeft: 8 }}
                            >
                              running
                            </span>
                          )}
                          {runtime[s.id]?.status === 'skipped' && (
                            <span
                              className="schedule-tag schedule-tag-disabled"
                              style={{ marginLeft: 8 }}
                              title={runtime[s.id]?.message}
                            >
                              skipped
                            </span>
                          )}
                        </div>
                        <div className="schedule-meta">
                          <span className="schedule-tag">
                            every {humanInterval(s.intervalMinutes)}
                          </span>
                          <span className="schedule-command">
                            {projectName(s.projectPath, projects)} ·{' '}
                            {truncate(s.prompt, 60)}
                          </span>
                          {s.lastRunAt && (
                            <span
                              className="muted"
                              style={{ marginLeft: 'auto' }}
                            >
                              last run {relativeTime(s.lastRunAt)}
                              {s.lastExitCode !== undefined &&
                                s.lastExitCode !== 0 &&
                                ' · failed'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="schedule-actions">
                        <button
                          onClick={() => onRunNow(s)}
                          disabled={runtime[s.id]?.status === 'started'}
                        >
                          {runtime[s.id]?.status === 'started'
                            ? 'Running...'
                            : 'Run now'}
                        </button>
                        <button onClick={() => onToggle(s)}>
                          {s.enabled ? 'Pause' : 'Enable'}
                        </button>
                        <button onClick={() => startEdit(s)}>Edit</button>
                        <button
                          className="danger-text"
                          onClick={() => onDelete(s.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <Editor
              draft={draft}
              projects={projects}
              providers={scheduleProviders}
              setDraft={setDraft}
              onCancel={() => setDraft(null)}
              onSave={onSave}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function humanInterval(mins: number): string {
  if (mins < 60) return `${mins}m`
  if (mins < 1440) return `${Math.round(mins / 60)}h`
  if (mins < 10080) return `${Math.round(mins / 1440)}d`
  return `${Math.round(mins / 10080)}w`
}
function projectName(path: string, projects: Project[]): string {
  return projects.find((p) => p.path === path)?.name ?? path
}
function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

interface EditorProps {
  draft: Schedule
  projects: Project[]
  providers: ProviderDefinition[]
  setDraft(s: Schedule): void
  onCancel(): void
  onSave(): void
}

function Editor({
  draft,
  projects,
  providers,
  setDraft,
  onCancel,
  onSave,
}: EditorProps) {
  // String draft so the field can be cleared mid-typing — eager Number()
  // coercion made it impossible to backspace to empty and retype.
  const [customInterval, setCustomInterval] = useState(
    String(draft.intervalMinutes),
  )
  useEffect(() => {
    setCustomInterval(String(draft.intervalMinutes))
  }, [draft.intervalMinutes])
  return (
    <div className="schedule-editor">
      <Row label="Name">
        <input
          type="text"
          placeholder="Daily summary"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </Row>
      <Row label="Provider">
        <select
          value={draft.provider}
          onChange={(e) =>
            setDraft({ ...draft, provider: e.target.value as Provider })
          }
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {providerLabel(p.id)}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Project">
        <select
          value={draft.projectPath}
          onChange={(e) => setDraft({ ...draft, projectPath: e.target.value })}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.path}>
              {p.name} — {p.path}
            </option>
          ))}
        </select>
      </Row>
      <Row label={draft.provider === 'shell' ? 'Shell command' : 'Prompt'}>
        <textarea
          rows={5}
          placeholder={
            draft.provider === 'shell'
              ? 'cd ./src && npm test'
              : 'Summarize commits since yesterday in CHANGELOG.md'
          }
          value={draft.prompt}
          onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
        />
      </Row>
      <Row label="Run every">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {PRESETS.map((p) => (
            <button
              key={p.minutes}
              className={`preset-chip${
                draft.intervalMinutes === p.minutes ? ' selected' : ''
              }`}
              onClick={() =>
                setDraft({ ...draft, intervalMinutes: p.minutes })
              }
            >
              {p.label}
            </button>
          ))}
          <input
            type="number"
            min={1}
            placeholder="custom min"
            value={customInterval}
            onChange={(e) => {
              setCustomInterval(e.target.value)
              const n = Number(e.target.value)
              if (Number.isFinite(n) && n >= 1)
                setDraft({ ...draft, intervalMinutes: Math.floor(n) })
            }}
            onBlur={() => setCustomInterval(String(draft.intervalMinutes))}
            style={{ width: 100 }}
          />
        </div>
      </Row>
      <Row label="Enabled">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
        />
      </Row>
      <div className="editor-actions">
        <button onClick={onCancel}>Cancel</button>
        <button className="btn-primary" onClick={onSave}>
          Save
        </button>
      </div>
    </div>
  )
}

function Row({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="settings-row">
      <label className="settings-label">{label}</label>
      <div className="settings-control">{children}</div>
    </div>
  )
}
