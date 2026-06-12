import { describe, expect, it, vi } from 'vitest'

interface FixtureRow {
  id: string
  project_id: string
  title: string
  directory: string
  time_created: number
  time_updated: number
  time_archived: number | null
  worktree: string | null
}

const fixtures = vi.hoisted(() => new Map<string, FixtureRow[]>())

vi.mock('better-sqlite3', () => {
  class FakeDatabase {
    constructor(private readonly dbPath: string) {
      if (!fixtures.has(dbPath)) throw new Error('missing fixture')
    }

    pragma(): void {
      /* no-op */
    }

    prepare(sql: string): { all: (...args: string[]) => FixtureRow[] } {
      return {
        all: (...args: string[]) => {
          const rows = fixtures.get(this.dbPath) ?? []
          if (!sql.includes('WHERE p.worktree = ? OR s.directory = ?')) {
            return rows
          }
          const [projectPath, directory] = args
          return rows.filter(
            (row) => row.worktree === projectPath || row.directory === directory,
          )
        },
      }
    }

    close(): void {
      /* no-op */
    }
  }

  return { default: FakeDatabase }
})

const { KiloStore } = await import('./kilo.js')

function row(
  id: string,
  projectId: string,
  worktree: string | null,
  directory: string,
  title: string,
  updatedAt: number,
  archivedAt: number | null = null,
): FixtureRow {
  return {
    id,
    project_id: projectId,
    title,
    directory,
    time_created: 1000,
    time_updated: updatedAt,
    time_archived: archivedAt,
    worktree,
  }
}

describe('KiloStore', () => {
  it('discovers sessions stored under Kilo global project by directory', async () => {
    fixtures.set('global-project-db', [
      row(
        'ses_shellsight_fixture_global',
        'global',
        '/',
        '/Users/me/project',
        'Build the feature',
        2000,
      ),
    ])
    const store = new KiloStore('global-project-db')

    await expect(store.listProjectInfos()).resolves.toEqual([
      {
        path: '/Users/me/project',
        sessionCount: 1,
        lastActivity: 2000,
      },
    ])
    await expect(store.listSessions('/Users/me/project')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'ses_shellsight_fixture_global',
        provider: 'kilo',
        projectId: '/Users/me/project',
        preview: 'Build the feature',
      }),
    )
  })

  it('groups non-root worktree sessions by project worktree', async () => {
    fixtures.set('worktree-db', [
      row(
        'ses_shellsight_fixture_worktree',
        'project-1',
        '/Users/me/worktree',
        '/Users/me/worktree/subdir',
        'Use project worktree',
        3000,
      ),
    ])
    const store = new KiloStore('worktree-db')

    await expect(store.listProjectInfos()).resolves.toEqual([
      {
        path: '/Users/me/worktree',
        sessionCount: 1,
        lastActivity: 3000,
      },
    ])
    await expect(store.listSessions('/Users/me/worktree')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'ses_shellsight_fixture_worktree',
        projectId: '/Users/me/worktree',
      }),
    )
  })

  it('does not count archived sessions in project discovery', async () => {
    fixtures.set('archived-db', [
      row(
        'ses_shellsight_fixture_archived',
        'global',
        '/',
        '/Users/me/project',
        'Archived task',
        4000,
        4500,
      ),
    ])
    const store = new KiloStore('archived-db')

    await expect(store.listProjectInfos()).resolves.toEqual([])
    await expect(store.listSessions('/Users/me/project')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'ses_shellsight_fixture_archived',
        archived: true,
      }),
    )
  })
})
