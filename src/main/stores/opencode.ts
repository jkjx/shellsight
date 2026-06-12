import Database from 'better-sqlite3'
import { promises as fs } from 'node:fs'
import type { Session } from '../../shared/types.js'
import { OPENCODE_DB } from '../paths.js'
import { loadSessionMeta } from '../store.js'
import { titleFromPrompt } from '../title-from-prompt.js'
import type { ProviderProjectInfo, SessionStore } from './types.js'

interface SessionRow {
  id: string
  project_id: string
  title: string
  directory: string
  time_created: number
  time_updated: number
  time_archived: number | null
}

function open(): Database.Database | null {
  try {
    const db = new Database(OPENCODE_DB, { readonly: true, fileMustExist: true })
    // Best-effort: enable WAL-aware reads. SQLite handles concurrent readers
    // even with a writer (opencode itself) via WAL.
    db.pragma('busy_timeout = 1000')
    return db
  } catch {
    return null
  }
}

export class OpenCodeStore implements SessionStore {
  readonly provider = 'opencode' as const

  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(OPENCODE_DB)
      return true
    } catch {
      return false
    }
  }

  async listProjectInfos(): Promise<ProviderProjectInfo[]> {
    const db = open()
    if (!db) return []
    try {
      // One joined query on one connection — the previous shape re-opened the
      // DB per project (N+1 synchronous opens on the main process).
      const rows = db
        .prepare<[], SessionRow & { worktree: string | null }>(
          `SELECT s.id, s.directory, s.time_updated, p.worktree
           FROM session s
           LEFT JOIN project p ON p.id = s.project_id`,
        )
        .all()
      const byPath = new Map<string, ProviderProjectInfo>()
      for (const r of rows) {
        const path =
          r.worktree && r.worktree !== '/' ? r.worktree : r.directory
        if (!path || path === '/') continue
        const meta = await loadSessionMeta('opencode', r.id)
        if (meta.trashedAt) continue
        const current = byPath.get(path)
        if (current) {
          current.sessionCount += 1
          current.lastActivity = Math.max(current.lastActivity, r.time_updated)
        } else {
          byPath.set(path, {
            path,
            sessionCount: 1,
            lastActivity: r.time_updated,
          })
        }
      }
      return Array.from(byPath.values())
    } finally {
      db.close()
    }
  }

  async listSessions(projectPath: string): Promise<Session[]> {
    const db = open()
    if (!db) return []
    try {
      // Match either by worktree or by session.directory directly.
      const rows = db
        .prepare<[string, string], SessionRow>(
          `SELECT s.id, s.project_id, s.title, s.directory, s.time_created, s.time_updated, s.time_archived
           FROM session s
           LEFT JOIN project p ON p.id = s.project_id
           WHERE p.worktree = ? OR s.directory = ?
           ORDER BY s.time_updated DESC`,
        )
        .all(projectPath, projectPath)
      const out: Session[] = []
      for (const r of rows) {
        const meta = await loadSessionMeta('opencode', r.id)
        out.push({
          id: r.id,
          provider: 'opencode',
          projectId: projectPath,
          title:
            meta.customTitle ??
            (r.title ? titleFromPrompt(r.title) : `Session · ${r.id.slice(0, 8)}`),
          preview: r.title ?? undefined,
          archived: meta.archived ?? r.time_archived != null,
          createdAt: r.time_created,
          updatedAt: r.time_updated,
          readAt: meta.readAt,
          pinned: meta.pinned,
          trashedAt: meta.trashedAt,
        })
      }
      return out
    } finally {
      db.close()
    }
  }

  // We don't delete OpenCode sessions from disk — they're in a live DB that
  // opencode itself owns. Use `opencode session delete <id>` for that.
}
