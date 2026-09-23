import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../shared/types.js'
import { spawnSpec } from './providers.js'
import { PtyManager } from './pty.js'

const base: Settings = { ...DEFAULT_SETTINGS }
let tmp: string | null = null

afterEach(async () => {
  if (tmp) await rm(tmp, { recursive: true, force: true })
  tmp = null
})

describe('spawnSpec', () => {
  it('claude: bare launch with no flags', async () => {
    await expect(spawnSpec('claude', undefined, base)).resolves.toEqual({
      cmd: 'claude',
      args: [],
    })
  })

  it('claude: resume passes --resume <id>', async () => {
    await expect(spawnSpec('claude', 'abc123', base)).resolves.toEqual({
      cmd: 'claude',
      args: ['--resume', 'abc123'],
    })
  })

  it('claude: fork appends --fork-session to the resume', async () => {
    await expect(spawnSpec('claude', 'abc123', base, true)).resolves.toEqual({
      cmd: 'claude',
      args: ['--resume', 'abc123', '--fork-session'],
    })
  })

  it('claude: fork is ignored without a session to resume', async () => {
    await expect(spawnSpec('claude', undefined, base, true)).resolves.toEqual({
      cmd: 'claude',
      args: [],
    })
  })

  it('claude: extra flags go before the resume args', async () => {
    const s: Settings = {
      ...base,
      claudeArgs: '--dangerously-skip-permissions',
    }
    await expect(spawnSpec('claude', 'abc123', s)).resolves.toEqual({
      cmd: 'claude',
      args: ['--dangerously-skip-permissions', '--resume', 'abc123'],
    })
  })

  it('claude: multiple quoted flags tokenize correctly', async () => {
    const s: Settings = {
      ...base,
      claudeArgs: '--model opus --append-system-prompt "be terse"',
    }
    await expect(spawnSpec('claude', undefined, s)).resolves.toEqual({
      cmd: 'claude',
      args: ['--model', 'opus', '--append-system-prompt', 'be terse'],
    })
  })

  it('honors a custom binary path', async () => {
    const s: Settings = { ...base, claudeBin: '/opt/claude/bin/claude' }
    await expect(spawnSpec('claude', undefined, s)).resolves.toMatchObject({
      cmd: '/opt/claude/bin/claude',
    })
  })

  it('codex: extra flags precede the resume subcommand', async () => {
    const s: Settings = { ...base, codexArgs: '--model gpt-5-codex' }
    await expect(spawnSpec('codex', 'sess9', s)).resolves.toEqual({
      cmd: 'codex',
      args: ['--model', 'gpt-5-codex', 'resume', 'sess9'],
    })
  })

  it('opencode: extra flags precede --session', async () => {
    const s: Settings = { ...base, opencodeArgs: '--foo bar' }
    await expect(spawnSpec('opencode', 'oc1', s)).resolves.toEqual({
      cmd: 'opencode',
      args: ['--foo', 'bar', '--session', 'oc1'],
    })
  })

  it('shell: defaults to a login shell', async () => {
    const s: Settings = { ...base, customShell: '/bin/bash' }
    await expect(spawnSpec('shell', undefined, s)).resolves.toEqual({
      cmd: '/bin/bash',
      args: ['-l'],
    })
  })

  it('shell: honors configured interactive flags', async () => {
    const s: Settings = { ...base, shellArgs: '-l -i' }
    await expect(spawnSpec('shell', undefined, s)).resolves.toEqual({
      cmd: process.env.SHELL || '/bin/zsh',
      args: ['-l', '-i'],
    })
  })
})

describe('PtyManager command resolution', () => {
  it('fails before spawn when the provider command is not executable', async () => {
    const oldPath = process.env.PATH
    const oldShell = process.env.SHELL
    process.env.PATH = ''
    process.env.SHELL = 'definitely-missing-shellsight-shell'
    const pty = new PtyManager()
    try {
      await expect(
        pty.start({
          provider: 'shell',
          projectPath: process.cwd(),
          cols: 80,
          rows: 24,
        }),
      ).rejects.toThrow(/Command not found|not executable/)
    } finally {
      process.env.PATH = oldPath
      process.env.SHELL = oldShell
    }
  })

  it('resolves a configured command from PATH before spawning', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'shellsight-pty-bin-'))
    const bin = join(tmp, 'zsh')
    await writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const oldPath = process.env.PATH
    const oldShell = process.env.SHELL
    process.env.PATH = tmp
    process.env.SHELL = 'zsh'
    try {
      const pty = new PtyManager()
      const paneId = await pty.start({
        provider: 'shell',
        projectPath: process.cwd(),
        cols: 80,
        rows: 24,
      })
      expect(paneId).toMatch(/[0-9a-f-]{36}/)
      pty.killAll()
    } finally {
      process.env.PATH = oldPath
      process.env.SHELL = oldShell
    }
  })
})
