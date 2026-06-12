import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../shared/types.js'
import { resolveSessionBatch, type SessionBatchSource } from './session-batch.js'

/** Build a minimal Session record for a project. */
function session(provider: Session['provider'], id: string, projectId: string): Session {
  return {
    provider,
    id,
    projectId,
    title: `${provider}:${id}`,
    preview: '',
    updatedAt: 0,
  } as Session
}

/** A fake source backed by an in-memory project → sessions map. Records how many
 *  times each project's sessions are listed so tests can assert the O(projects)
 *  guarantee. */
function fakeSource(projects: Record<string, Session[]>): {
  source: SessionBatchSource
  listSessionsCalls: () => string[]
} {
  const calls: string[] = []
  const ids = Object.keys(projects)
  return {
    listSessionsCalls: () => calls,
    source: {
      listProjects: vi.fn(async () => ids.map((id) => ({ id, path: `/p/${id}` }))),
      listSessions: vi.fn(async (path: string) => {
        const id = path.replace('/p/', '')
        calls.push(id)
        return projects[id] ?? []
      }),
    },
  }
}

describe('resolveSessionBatch', () => {
  it('resolves refs to their live Session records', async () => {
    const a = session('shell', 's1', 'projA')
    const b = session('claude', 's2', 'projB')
    const { source } = fakeSource({ projA: [a], projB: [b] })

    const resolved = await resolveSessionBatch(
      [
        { provider: 'shell', projectId: 'projA', sessionId: 's1' },
        { provider: 'claude', projectId: 'projB', sessionId: 's2' },
      ],
      source,
    )

    expect(resolved).toEqual([a, b])
  })

  it('lists each project exactly once even when it has many refs', async () => {
    const sessions = ['s1', 's2', 's3'].map((id) => session('shell', id, 'projA'))
    const { source, listSessionsCalls } = fakeSource({ projA: sessions })

    await resolveSessionBatch(
      sessions.map((s) => ({
        provider: 'shell' as const,
        projectId: 'projA',
        sessionId: s.id,
      })),
      source,
    )

    // The whole point of the helper: one disk scan per project, not per ref.
    expect(listSessionsCalls()).toEqual(['projA'])
  })

  it('drops refs whose project is unknown', async () => {
    const a = session('shell', 's1', 'projA')
    const { source, listSessionsCalls } = fakeSource({ projA: [a] })

    const resolved = await resolveSessionBatch(
      [
        { provider: 'shell', projectId: 'projA', sessionId: 's1' },
        { provider: 'shell', projectId: 'ghost', sessionId: 's9' },
      ],
      source,
    )

    expect(resolved).toEqual([a])
    // Unknown project is never listed.
    expect(listSessionsCalls()).toEqual(['projA'])
  })

  it('drops refs whose session no longer exists in its project', async () => {
    const a = session('shell', 's1', 'projA')
    const { source } = fakeSource({ projA: [a] })

    const resolved = await resolveSessionBatch(
      [{ provider: 'shell', projectId: 'projA', sessionId: 'gone' }],
      source,
    )

    expect(resolved).toEqual([])
  })

  it('distinguishes sessions that share an id across providers', async () => {
    const shell = session('shell', 'dup', 'projA')
    const claude = session('claude', 'dup', 'projA')
    const { source } = fakeSource({ projA: [shell, claude] })

    const resolved = await resolveSessionBatch(
      [{ provider: 'claude', projectId: 'projA', sessionId: 'dup' }],
      source,
    )

    expect(resolved).toEqual([claude])
  })

  it('rejects unsafe session ids before touching the source', async () => {
    const { source, listSessionsCalls } = fakeSource({ projA: [] })

    await expect(
      resolveSessionBatch(
        [{ provider: 'shell', projectId: 'projA', sessionId: '../escape' }],
        source,
      ),
    ).rejects.toThrow(/Invalid session id/)

    expect(source.listProjects).not.toHaveBeenCalled()
    expect(listSessionsCalls()).toEqual([])
  })

  it('returns nothing for an empty batch and never scans a project', async () => {
    const { source, listSessionsCalls } = fakeSource({ projA: [] })

    const resolved = await resolveSessionBatch([], source)

    expect(resolved).toEqual([])
    expect(listSessionsCalls()).toEqual([])
  })
})
