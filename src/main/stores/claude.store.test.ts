import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClaudeStore, invalidateClaudeCache } from './claude.js'

/**
 * Regression tests for the count/expand consistency bug: Claude collapses `/`,
 * `_`, and `.` all to `-` in its directory names, so a session whose real cwd
 * is `/a/b_c` is stored in a dir named `-a-b-c`. The old listSessions re-encoded
 * the path (only `/`→`-`) and looked in `-a-b_c`, which doesn't exist — so the
 * count said 1 but the expanded list was empty. Both now key off the real cwd.
 */
describe('ClaudeStore (fixture-backed)', () => {
  let base: string
  let store: ClaudeStore

  async function writeSession(
    dirName: string,
    id: string,
    cwd: string | null,
    userText = 'hello there',
    assistantTimestamp?: string,
  ): Promise<void> {
    const dir = join(base, dirName)
    await fs.mkdir(dir, { recursive: true })
    const lines = [
      JSON.stringify({ type: 'summary', summary: 'a summary' }),
      JSON.stringify({
        type: 'user',
        cwd: cwd ?? undefined,
        timestamp: '2026-01-01T00:00:00.000Z',
        message: { role: 'user', content: userText },
      }),
    ]
    if (assistantTimestamp) {
      lines.push(
        JSON.stringify({
          type: 'assistant',
          cwd: cwd ?? undefined,
          timestamp: assistantTimestamp,
          message: { role: 'assistant', content: 'done' },
        }),
      )
    }
    await fs.writeFile(join(dir, `${id}.jsonl`), lines.join('\n'), 'utf8')
  }

  beforeEach(async () => {
    invalidateClaudeCache()
    base = await fs.mkdtemp(join(tmpdir(), 'shellsight-claude-'))
    store = new ClaudeStore(base)
  })

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true })
  })

  it('lists a session whose dir name collapsed `_` to `-`', async () => {
    // Real cwd has an underscore; Claude stored it in a dash-collapsed dir.
    await writeSession(
      '-Users-me-gh-gebiz-zz-inoetic',
      'sess-1',
      '/Users/me/gh/gebiz/zz_inoetic',
    )
    const sessions = await store.listSessions('/Users/me/gh/gebiz/zz_inoetic')
    expect(sessions).toHaveLength(1)
    expect(sessions[0].id).toBe('sess-1')
  })

  it('count from listProjectInfos matches the expanded listSessions', async () => {
    await writeSession('-', 'root-1', '/')
    await writeSession('-', 'no-cwd', null) // summary-only, no cwd anywhere
    await writeSession('-Users-me-proj', 'p1', '/Users/me/proj')
    await writeSession('-Users-me-proj', 'p2', '/Users/me/proj')

    const infos = await store.listProjectInfos()
    const rootInfo = infos.find((i) => i.path === '/')
    const projInfo = infos.find((i) => i.path === '/Users/me/proj')

    // The no-cwd file is excluded everywhere.
    expect(rootInfo?.sessionCount).toBe(1)
    expect(projInfo?.sessionCount).toBe(2)

    expect(await store.listSessions('/')).toHaveLength(1)
    expect(await store.listSessions('/Users/me/proj')).toHaveLength(2)
  })

  it('attributes sessions by real cwd even when they share one directory', async () => {
    // A directory can hold files with different internal cwds (e.g. resumed
    // sessions). Each must be attributed to its own cwd, not the dir name.
    await writeSession('-Users-me-mixed', 'a', '/Users/me/mixed')
    await writeSession('-Users-me-mixed', 'b', '/Users/me/elsewhere')

    expect(await store.listSessions('/Users/me/mixed')).toHaveLength(1)
    expect(await store.listSessions('/Users/me/elsewhere')).toHaveLength(1)
  })

  it('returns an empty list (not a throw) when nothing matches', async () => {
    await writeSession('-Users-me-proj', 'p1', '/Users/me/proj')
    expect(await store.listSessions('/Users/me/nope')).toEqual([])
  })

  it('uses assistant output as the session activity timestamp', async () => {
    await writeSession(
      '-Users-me-proj',
      'p1',
      '/Users/me/proj',
      'run the long task',
      '2026-01-01T00:05:00.000Z',
    )

    await expect(store.listSessions('/Users/me/proj')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'p1',
        updatedAt: Date.parse('2026-01-01T00:05:00.000Z'),
      }),
    )
    await expect(store.listProjectInfos()).resolves.toContainEqual(
      expect.objectContaining({
        path: '/Users/me/proj',
        lastActivity: Date.parse('2026-01-01T00:05:00.000Z'),
      }),
    )
  })

  it('indexes a larger session history fixture consistently', async () => {
    const cwd = '/Users/me/large-project'
    await Promise.all(
      Array.from({ length: 250 }, (_, i) =>
        writeSession('-Users-me-large-project', `session-${i}`, cwd),
      ),
    )

    expect(await store.listProjectInfos()).toContainEqual({
      path: cwd,
      sessionCount: 250,
      lastActivity: Date.parse('2026-01-01T00:00:00.000Z'),
    })
    expect(await store.listSessions(cwd)).toHaveLength(250)
  })
})
