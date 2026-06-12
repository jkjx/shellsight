import Database from 'better-sqlite3'
import { promises as fs } from 'node:fs'
import type { Session } from '../../shared/types.js'
import { KILO_DB } from '../paths.js'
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

interface SessionProjectRow extends SessionRow {
  worktree: string | null
}

function open(dbPath: string): Database.Database | null {
  try {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true })
    // Best-effort: tolerate a concurrent writer (kilo itself) under WAL.
    db.pragma('busy_timeout = 1000')
    return db
  } catch {
    return null
  }
}

function projectPathForRow(row: Pick<SessionProjectRow, 'directory' | 'worktree'>): string {
  return row.worktree && row.worktree !== '/' ? row.worktree : row.directory
}

export class KiloStore implements SessionStore {
  readonly provider = 'kilo' as const

  constructor(private readonly dbPath = KILO_DB) {}

  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(this.dbPath)
      return true
    } catch {
      return false
    }
  }

  async listProjectInfos(): Promise<ProviderProjectInfo[]> {
    const db = open(this.dbPath)
    if (!db) return []
    try {
      const rows = db
        .prepare<[], SessionProjectRow>(
          `SELECT s.id, s.project_id, s.title, s.directory, s.time_created, s.time_updated, s.time_archived, p.worktree
           FROM session s
           LEFT JOIN project p ON p.id = s.project_id`,
        )
        .all()
      const byPath = new Map<string, ProviderProjectInfo>()
      for (const r of rows) {
        const path = projectPathForRow(r)
        if (!path || path === '/') continue
        const meta = await loadSessionMeta('kilo', r.id)
        const archived = meta.archived ?? r.time_archived != null
        if (meta.trashedAt || archived) continue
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
    const db = open(this.dbPath)
    if (!db) return []
    try {
      // Match either by project worktree or by the session's own directory.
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
        const meta = await loadSessionMeta('kilo', r.id)
        out.push({
          id: r.id,
          provider: 'kilo',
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

  // We don't delete Kilo sessions from disk — they live in a DB that kilo
  // itself owns. Use `kilo session delete <id>` for that.
}
