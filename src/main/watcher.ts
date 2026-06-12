import chokidar, { FSWatcher } from 'chokidar'
import { EventEmitter } from 'node:events'
import type { ChangeEvent } from '../shared/types.js'
import {
  CLAUDE_PROJECTS_DIR,
  CODEX_SESSIONS_DIR,
  KILO_DB,
  KILO_DB_WAL,
  SHELLSIGHT_PROJECTS_FILE,
  SHELLSIGHT_SESSIONS_DIR,
  SHELLSIGHT_SETTINGS_FILE,
  OPENCODE_DB,
  OPENCODE_DB_WAL,
} from './paths.js'
import { invalidateClaudeMemo } from './stores/claude.js'
import { invalidateCodexMemo } from './stores/codex.js'

/**
 * Watches every backing store (Claude jsonl, Codex jsonl, OpenCode WAL,
 * ShellSight metadata) and emits coalesced ChangeEvents so the renderer
 * doesn't thrash during a session write burst.
 */
export class Watcher extends EventEmitter {
  private watcher?: FSWatcher
  private pending = new Set<string>()
  private timer?: NodeJS.Timeout

  start(): void {
    if (this.watcher) return
    this.watcher = chokidar.watch(
      [
        CLAUDE_PROJECTS_DIR,
        CODEX_SESSIONS_DIR,
        OPENCODE_DB,
        OPENCODE_DB_WAL,
        KILO_DB,
        KILO_DB_WAL,
        SHELLSIGHT_PROJECTS_FILE,
        SHELLSIGHT_SESSIONS_DIR,
        SHELLSIGHT_SETTINGS_FILE,
      ],
      {
        ignoreInitial: true,
        depth: 5, // codex nests YYYY/MM/DD/file.jsonl
        awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 40 },
      },
    )

    const queue = (path: string) => {
      this.pending.add(path)
      if (this.timer) return
      this.timer = setTimeout(() => this.flush(), 150)
    }

    this.watcher.on('add', queue)
    this.watcher.on('change', queue)
    this.watcher.on('unlink', queue)
    this.watcher.on('addDir', queue)
    this.watcher.on('unlinkDir', queue)
    this.watcher.on('error', (err) => {
      console.error('[watcher] filesystem watch failed:', err)
    })
  }

  private flush(): void {
    const paths = Array.from(this.pending)
    this.pending.clear()
    this.timer = undefined

    let projectsChanged = false
    let sessionsChanged = false
    let settingsChanged = false
    let codexChanged = false
    let claudeChanged = false

    for (const p of paths) {
      if (p === SHELLSIGHT_SETTINGS_FILE) {
        settingsChanged = true
      } else if (p === SHELLSIGHT_PROJECTS_FILE) {
        projectsChanged = true
      } else if (p.startsWith(SHELLSIGHT_SESSIONS_DIR)) {
        sessionsChanged = true
      } else if (p.startsWith(CLAUDE_PROJECTS_DIR)) {
        claudeChanged = true
        projectsChanged = true
        sessionsChanged = true
      } else if (p.startsWith(CODEX_SESSIONS_DIR)) {
        codexChanged = true
        projectsChanged = true
        sessionsChanged = true
      } else if (
        p === OPENCODE_DB ||
        p === OPENCODE_DB_WAL ||
        p === KILO_DB ||
        p === KILO_DB_WAL
      ) {
        projectsChanged = true
        sessionsChanged = true
      }
    }

    if (codexChanged) invalidateCodexMemo()
    if (claudeChanged) invalidateClaudeMemo()

    if (projectsChanged) this.emit('change', { kind: 'projects' } satisfies ChangeEvent)
    if (sessionsChanged) this.emit('change', { kind: 'sessions' } satisfies ChangeEvent)
    if (settingsChanged) this.emit('change', { kind: 'settings' } satisfies ChangeEvent)
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    await this.watcher?.close()
    this.timer = undefined
    this.watcher = undefined
    this.pending.clear()
  }
}
