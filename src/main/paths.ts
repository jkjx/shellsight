import { homedir } from 'node:os'
import { join } from 'node:path'

export const HOME = homedir()

// Claude
export const CLAUDE_DIR = join(HOME, '.claude')
export const CLAUDE_PROJECTS_DIR = join(CLAUDE_DIR, 'projects')

// Codex
export const CODEX_DIR = join(HOME, '.codex')
export const CODEX_SESSIONS_DIR = join(CODEX_DIR, 'sessions')

// OpenCode
export const OPENCODE_DATA_DIR = join(HOME, '.local', 'share', 'opencode')
export const OPENCODE_DB = join(OPENCODE_DATA_DIR, 'opencode.db')
export const OPENCODE_DB_WAL = join(OPENCODE_DATA_DIR, 'opencode.db-wal')

// Kilo Code
export const KILO_DATA_DIR = join(HOME, '.local', 'share', 'kilo')
export const KILO_DB = process.env['KILO_DB'] ?? join(KILO_DATA_DIR, 'kilo.db')
export const KILO_DB_WAL = join(KILO_DATA_DIR, 'kilo.db-wal')

// ShellSight. SHELLSIGHT_DATA_DIR lets `npm run dev` point at a throwaway dir
// (~/.shellsight-dev) so a dev build never shares state with an installed copy.
export const SHELLSIGHT_DIR = process.env['SHELLSIGHT_DATA_DIR'] ?? join(HOME, '.shellsight')
export const SHELLSIGHT_PROJECTS_FILE = join(SHELLSIGHT_DIR, 'projects.json')
export const SHELLSIGHT_SESSIONS_DIR = join(SHELLSIGHT_DIR, 'sessions')
export const SHELLSIGHT_SETTINGS_FILE = join(SHELLSIGHT_DIR, 'settings.json')
export const SHELLSIGHT_SCHEDULES_FILE = join(SHELLSIGHT_DIR, 'schedules.json')
export const SHELLSIGHT_WORKSPACE_FILE = join(SHELLSIGHT_DIR, 'workspace.json')
export const SHELLSIGHT_PROVIDERS_FILE = join(SHELLSIGHT_DIR, 'providers.json')

/**
 * Claude Code's project-directory naming, approximated.
 *
 * ⚠️ LOSSY AND NOT REVERSIBLE. Claude collapses `/`, `_`, and `.` (and likely
 * other chars) all to `-`, so `/a/b_c`, `/a/b-c`, and `/a/b.c` can share one
 * directory name. Do NOT use this to LOCATE a session file from a cwd — that
 * was a real bug (counts disagreed with the expanded list). Find sessions by
 * matching the real `cwd` stored inside each jsonl instead (see
 * ClaudeStore.collectHeads). This helper is retained only to document the
 * scheme and is intentionally not used for lookups.
 */
export function encodeClaudePath(absPath: string): string {
  return absPath.replace(/\//g, '-')
}
