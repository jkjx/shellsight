import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

let tmp: string | null = null

vi.mock('./paths.js', async () => {
  tmp = await mkdtemp(join(tmpdir(), 'shellsight-projects-'))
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
    SHELLSIGHT_DIR: join(tmp, '.shellsight'),
    SHELLSIGHT_PROJECTS_FILE: join(tmp, '.shellsight', 'projects.json'),
    SHELLSIGHT_PROVIDERS_FILE: join(tmp, '.shellsight', 'providers.json'),
    SHELLSIGHT_SESSIONS_DIR: join(tmp, '.shellsight', 'sessions'),
    SHELLSIGHT_SETTINGS_FILE: join(tmp, '.shellsight', 'settings.json'),
    SHELLSIGHT_SCHEDULES_FILE: join(tmp, '.shellsight', 'schedules.json'),
    SHELLSIGHT_WORKSPACE_FILE: join(tmp, '.shellsight', 'workspace.json'),
    encodeClaudePath: (absPath: string) => absPath.replace(/\//g, '-'),
  }
})

const store = await import('./store.js')
const { nextProjectOrder } = store

afterEach(async () => {
  if (tmp) await rm(tmp, { recursive: true, force: true })
})

describe('nextProjectOrder', () => {
  it('places a new project before unordered projects', () => {
    expect(
      nextProjectOrder({
        projects: {
          '/tmp/a': { addedAt: 1 },
          '/tmp/b': { addedAt: 2 },
        },
      }),
    ).toBe(-1)
  })

  it('places a new project before the current first ordered project', () => {
    expect(
      nextProjectOrder({
        projects: {
          '/tmp/a': { addedAt: 1, order: 4 },
          '/tmp/b': { addedAt: 2, order: -3 },
        },
      }),
    ).toBe(-4)
  })
})

describe('addProjectMeta', () => {
  it('unarchives an existing project and moves it to the top', async () => {
    await store.ensureShellSightDirs()
    await store.addProjectMeta('/tmp/older')
    await store.addProjectMeta('/tmp/restored')
    await store.patchProject('/tmp/restored', { archived: true, order: 10 })

    await store.addProjectMeta('/tmp/restored')

    await expect(store.loadProjects()).resolves.toMatchObject({
      projects: {
        '/tmp/restored': {
          archived: false,
          order: -2,
        },
      },
    })
  })
})
