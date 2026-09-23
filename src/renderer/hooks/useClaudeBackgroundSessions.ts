import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ClaudeBackgroundSession } from '@shared/types'
import { api } from '../api'

const POLL_MS = 15_000

/** Claude session id → its background-session entry. */
export type BackgroundSessions = ReadonlyMap<string, ClaudeBackgroundSession>

const EMPTY: BackgroundSessions = new Map()

export const BackgroundSessionsContext =
  createContext<BackgroundSessions>(EMPTY)

export function useBackgroundSessions(): BackgroundSessions {
  return useContext(BackgroundSessionsContext)
}

/**
 * Tracks which Claude sessions are running as background sessions (started
 * with `claude --bg`, or sent to the background from the TUI). Polls while the
 * window is visible; `refresh` forces an update after stopping one.
 */
export function useClaudeBackgroundSessions(enabled: boolean): {
  backgroundSessions: BackgroundSessions
  refresh: () => Promise<void>
} {
  const [backgroundSessions, setBackgroundSessions] =
    useState<BackgroundSessions>(EMPTY)

  const refresh = useCallback(async () => {
    if (!enabled) {
      setBackgroundSessions(EMPTY)
      return
    }
    try {
      const list = await api.listClaudeBackgroundSessions()
      setBackgroundSessions((prev) => {
        const next = new Map(list.map((s) => [s.sessionId, s]))
        return sameSessions(prev, next) ? prev : next
      })
    } catch (err) {
      console.error('[claude] listing background sessions failed:', err)
    }
  }, [enabled])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return { backgroundSessions, refresh }
}

function sameSessions(a: BackgroundSessions, b: BackgroundSessions): boolean {
  if (a.size !== b.size) return false
  for (const [id, s] of b) {
    const prev = a.get(id)
    if (!prev || prev.handle !== s.handle || prev.status !== s.status)
      return false
  }
  return true
}
