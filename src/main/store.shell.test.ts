import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

let tmp: string | null = null

vi.mock('./paths.js', async () => {
  tmp = await mkdtemp(join(tmpdir(), 'shellsight-shell-sessions-'))
  return {
    HOME: tmp,
    CLAUDE_DIR: join(tmp, '.claude'),
    CLAUDE_PROJECTS_DIR: join(tmp, '.claude', 'projects'),
    CODEX_DIR: join(tmp, '.codex'),
    CODEX_SESSIONS_DIR: join(tmp, '.codex', 'sessions'),
    OPENCODE_DATA_DIR: join(tmp, '.local', 'share', 'opencode'),
    OPENCODE_DB: join(tmp, '.local', 'share', 'opencode', 'opencode.db'),
    OPENCODE_DB_WAL: join(
      tmp,
      '.local',
      'share',
      'opencode',
      'opencode.db-wal',
    ),
    KILO_DATA_DIR: join(tmp, '.local', 'share', 'kilo'),
    KILO_DB: join(tmp, '.local', 'share', 'kilo', 'kilo.db'),
    KILO_DB_WAL: join(tmp, '.local', 'share', 'kilo', 'kilo.db-wal'),
    SHELLSIGHT_DIR: join(tmp, '.shellsight'),
    SHELLSIGHT_PROJECTS_FILE: join(tmp, '.shellsight', 'projects.json'),
    SHELLSIGHT_PROVIDERS_FILE: join(tmp, '.shellsight', 'providers.json'),
    SHELLSIGHT_SESSIONS_DIR: join(tmp, '.shellsight', 'sessions'),
    SHELLSIGHT_SETTINGS_FILE: join(tmp, '.shellsight', 'settings.json'),
    SHELLSIGHT_SCHEDULES_FILE: join(tmp, '.shellsight', 'schedules.json'),
    encodeClaudePath: (absPath: string) => absPath.replace(/\//g, '-'),
  }
})

const store = await import('./store.js')
const stores = await import('./stores/index.js')

afterEach(async () => {
  if (tmp) await rm(tmp, { recursive: true, force: true })
})

describe('shell sessions', () => {
  it('persists, lists, renames, archives, and deletes shell sessions', async () => {
    await store.ensureShellSightDirs()

    const created = await store.createShellSession('/tmp/project')
    expect(created.provider).toBe('shell')
    expect(created.projectId).toBe('/tmp/project')
    expect(created.title).toBe('Shell')

    await store.patchShellSession(created.id, {
      title: 'Dev shell',
      archived: true,
      updatedAt: created.updatedAt + 1,
    })

    const sessions = await store.listShellSessions('/tmp/project')
    expect(sessions).toMatchObject([
      {
        id: created.id,
        provider: 'shell',
        projectId: '/tmp/project',
        title: 'Dev shell',
        archived: true,
      },
    ])
    await expect(stores.listSessions('/tmp/project')).resolves.toContainEqual(
      expect.objectContaining({
        id: created.id,
        provider: 'shell',
        projectId: '/tmp/project',
        title: 'Dev shell',
      }),
    )
    await expect(stores.listProjects()).resolves.toContainEqual({
      id: '/tmp/project',
      path: '/tmp/project',
      name: 'project',
      archived: false,
      expanded: false,
      sessions: { claude: 0, codex: 0, opencode: 0, kilo: 0, shell: 0 },
      lastActivity: created.updatedAt + 1,
    })

    await store.patchShellSession(created.id, {
      archived: false,
      updatedAt: created.updatedAt + 2,
    })
    await expect(stores.listProjects()).resolves.toContainEqual(
      expect.objectContaining({
        id: '/tmp/project',
        sessions: { claude: 0, codex: 0, opencode: 0, kilo: 0, shell: 1 },
      }),
    )
    await expect(stores.search('Dev shell')).resolves.toContainEqual(
      expect.objectContaining({
        type: 'session',
        session: expect.objectContaining({ id: created.id }),
      }),
    )

    await store.deleteShellSession(created.id)
    await expect(store.listShellSessions('/tmp/project')).resolves.toEqual([])
  })

  it('preserves concurrent patches to the same shell session', async () => {
    await store.ensureShellSightDirs()

    const created = await store.createShellSession('/tmp/project')
    await Promise.all([
      store.patchShellSession(created.id, { title: 'Dev shell' }),
      store.patchShellSession(created.id, { archived: true }),
    ])

    await expect(store.listShellSessions('/tmp/project')).resolves.toContainEqual(
      expect.objectContaining({
        id: created.id,
        title: 'Dev shell',
        archived: true,
      }),
    )
  })
})

describe('custom providers', () => {
  it('bounds provider fields and strips unsafe color values', async () => {
    await store.ensureShellSightDirs()

    await expect(
      store.saveCustomProvider({
        id: 'tool',
        label: 'Tool',
        command: '/usr/bin/true',
        args: '--flag',
        iconColor: 'url(https://example.com/icon.png)',
      }),
    ).resolves.toMatchObject({
      id: 'tool',
      iconColor: undefined,
    })
    await expect(
      store.saveCustomProvider({
        id: 'tool2',
        label: 'Tool 2',
        command: '/usr/bin/true',
        iconColor: '#79c8c8',
      }),
    ).resolves.toMatchObject({
      id: 'tool2',
      iconColor: '#79c8c8',
    })
    await expect(
      store.saveCustomProvider({
        id: 'unsafe-svg',
        label: 'Unsafe SVG',
        command: '/usr/bin/true',
        iconSvg: '<svg><foreignObject><iframe src="https://example.com" /></foreignObject></svg>',
      }),
    ).resolves.toMatchObject({
      id: 'unsafe-svg',
      iconSvg: undefined,
    })
    await expect(
      store.saveCustomProvider({
        id: 'too-long',
        label: 'Too long',
        command: 'x'.repeat(2001),
      }),
    ).rejects.toThrow(/command/)
  })
})

describe('store JSON loading', () => {
  it('falls back instead of throwing when settings JSON is malformed', async () => {
    await store.ensureShellSightDirs()
    await writeFile(join(tmp!, '.shellsight', 'settings.json'), '{bad json', 'utf8')

    await expect(store.loadSettings()).resolves.toMatchObject({
      defaultProvider: 'claude',
    })
  })

  it('ignores invalid settings values loaded from disk', async () => {
    await store.ensureShellSightDirs()
    await writeFile(
      join(tmp!, '.shellsight', 'settings.json'),
      JSON.stringify({
        terminalFontSize: 99,
        terminalScrollback: 10,
        inactivePaneBufferKb: 1,
        batchTerminalWrites: 'yes',
        scanInactivePanesForPrompts: 'yes',
        hideInactiveAfterDays: -1,
        disabledBuiltInProviders: ['codex', 'unknown'],
        explorerVisible: 'yes',
      }),
      'utf8',
    )

    const settings = await store.loadSettings()
    expect(settings).toMatchObject({
      terminalFontSize: 14,
      terminalScrollback: 3000,
      inactivePaneBufferKb: 500,
      batchTerminalWrites: true,
      scanInactivePanesForPrompts: false,
      hideInactiveAfterDays: 0,
    })
    expect(settings).not.toHaveProperty('explorerVisible')
    expect(settings).not.toHaveProperty('disabledBuiltInProviders')
  })
})
