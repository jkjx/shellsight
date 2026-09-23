import { describe, expect, it } from 'vitest'
import {
  validatePtyStartOptions,
  validateSchedule,
  validateSettingsPatch,
  validateWorkspacePanes,
} from './validation.js'

describe('validation', () => {
  it('keeps workspace panes without a session id', () => {
    expect(
      validateWorkspacePanes([
        {
          provider: 'claude',
          projectPath: '/tmp/project',
          active: true,
        },
      ]),
    ).toEqual([
      {
        provider: 'claude',
        projectPath: '/tmp/project',
        sessionId: undefined,
        active: true,
      },
    ])
  })

  it('rejects unsafe pty resume session ids', () => {
    expect(() =>
      validatePtyStartOptions({
        provider: 'claude',
        projectPath: '/tmp/project',
        resumeSessionId: '../secret',
        cols: 80,
        rows: 24,
      }),
    ).toThrow(/resumeSessionId/)
  })

  it('only keeps forkSession for a Claude resume', () => {
    const opts = { projectPath: '/tmp/project', cols: 80, rows: 24 }
    expect(
      validatePtyStartOptions({
        ...opts,
        provider: 'claude',
        resumeSessionId: 'abc',
        forkSession: true,
      }).forkSession,
    ).toBe(true)
    expect(
      validatePtyStartOptions({ ...opts, provider: 'claude', forkSession: true })
        .forkSession,
    ).toBeUndefined()
    expect(
      validatePtyStartOptions({
        ...opts,
        provider: 'codex',
        resumeSessionId: 'abc',
        forkSession: true,
      }).forkSession,
    ).toBeUndefined()
  })

  it('normalizes and bounds schedule payloads', () => {
    expect(
      validateSchedule({
        name: 'Daily',
        prompt: 'Summarize',
        projectPath: '/tmp/project',
        provider: 'codex',
        intervalMinutes: 60,
        enabled: true,
        createdAt: 1,
      }),
    ).toMatchObject({
      id: '',
      name: 'Daily',
      provider: 'codex',
      intervalMinutes: 60,
      enabled: true,
    })

    expect(() =>
      validateSchedule({
        name: 'Bad',
        prompt: 'Run',
        projectPath: '/tmp/project',
        provider: 'codex',
        intervalMinutes: 0,
        enabled: true,
        createdAt: 1,
      }),
    ).toThrow(/intervalMinutes/)
  })

  it('accepts only supported settings values', () => {
    expect(validateSettingsPatch({ accentColor: 'teal' })).toEqual({
      accentColor: 'teal',
    })
    expect(
      validateSettingsPatch({ explorerVisible: true, explorerWidth: 320 }),
    ).toEqual({ explorerVisible: true, explorerWidth: 320 })
    expect(validateSettingsPatch({ sidebarTintOpacity: 1 })).toEqual({
      sidebarTintOpacity: 1,
    })
    expect(
      validateSettingsPatch({
        disabledBuiltInProviders: ['opencode', 'shell', 'opencode'],
      }),
    ).toEqual({
      disabledBuiltInProviders: ['opencode', 'shell'],
    })
    expect(
      validateSettingsPatch({
        terminalScrollback: 5000,
        inactivePaneBufferKb: 1024,
        batchTerminalWrites: false,
        scanInactivePanesForPrompts: true,
      }),
    ).toEqual({
      terminalScrollback: 5000,
      inactivePaneBufferKb: 1024,
      batchTerminalWrites: false,
      scanInactivePanesForPrompts: true,
    })
    expect(() => validateSettingsPatch({ terminalFontSize: 99 })).toThrow(
      /terminalFontSize/,
    )
    expect(() => validateSettingsPatch({ terminalScrollback: 100 })).toThrow(
      /terminalScrollback/,
    )
    expect(() => validateSettingsPatch({ inactivePaneBufferKb: 11 })).toThrow(
      /inactivePaneBufferKb/,
    )
    expect(() => validateSettingsPatch({ explorerWidth: 999 })).toThrow(
      /explorerWidth/,
    )
    expect(() => validateSettingsPatch({ sidebarTintOpacity: 1.1 })).toThrow(
      /sidebarTintOpacity/,
    )
    expect(() =>
      validateSettingsPatch({ disabledBuiltInProviders: ['custom'] }),
    ).toThrow(/disabledBuiltInProviders/)
  })

  it('accepts terminalTheme and confirmSessionDelete', () => {
    expect(validateSettingsPatch({ terminalTheme: 'solarized-light' })).toEqual(
      { terminalTheme: 'solarized-light' },
    )
    expect(() => validateSettingsPatch({ terminalTheme: 'hotdog-stand' })).toThrow(
      /terminalTheme/,
    )
    expect(validateSettingsPatch({ confirmSessionDelete: false })).toEqual({
      confirmSessionDelete: false,
    })
    expect(() =>
      validateSettingsPatch({ confirmSessionDelete: 'yes' }),
    ).toThrow(/confirmSessionDelete/)
  })

  it('allows disabling the kilo built-in', () => {
    expect(
      validateSettingsPatch({ disabledBuiltInProviders: ['kilo'] }),
    ).toEqual({ disabledBuiltInProviders: ['kilo'] })
  })

  it('passes zoomFactor through, snapped and clamped to a step', () => {
    expect(validateSettingsPatch({ zoomFactor: 1.25 })).toEqual({
      zoomFactor: 1.25,
    })
    // Off-grid values snap to the nearest supported step...
    expect(validateSettingsPatch({ zoomFactor: 1.2 })).toEqual({
      zoomFactor: 1.25,
    })
    // ...and out-of-range values clamp into the supported range.
    expect(validateSettingsPatch({ zoomFactor: 99 })).toEqual({
      zoomFactor: 3,
    })
  })
})
