import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import type { Schedule, Settings } from '../shared/types.js'
import { SHELLSIGHT_SCHEDULES_FILE } from './paths.js'
import {
  isKnownProvider,
  scheduleSpawnSpec,
  scheduleSupportsSession,
} from './providers.js'
import { validateSchedule } from './validation.js'

interface SchedulesFile {
  schedules: Schedule[]
}

async function readFile(): Promise<SchedulesFile> {
  try {
    const text = await fs.readFile(SHELLSIGHT_SCHEDULES_FILE, 'utf8')
    const parsed = JSON.parse(text) as SchedulesFile
    if (!Array.isArray(parsed.schedules)) return { schedules: [] }
    return parsed
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      return { schedules: [] }
    if (err instanceof SyntaxError) {
      console.warn(
        `[scheduler] ignoring malformed schedules file: ${err.message}`,
      )
      return { schedules: [] }
    }
    throw err
  }
}

async function writeFile(data: SchedulesFile): Promise<void> {
  await fs.mkdir(dirname(SHELLSIGHT_SCHEDULES_FILE), { recursive: true })
  // randomUUID keeps the temp name unique even for same-millisecond writes,
  // avoiding the rename ENOENT race (see writeJsonAtomic in store.ts).
  const tmp = `${SHELLSIGHT_SCHEDULES_FILE}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tmp, SHELLSIGHT_SCHEDULES_FILE)
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

// Build a sanitized env for a non-interactive CLI run.
// Mirrors cleanEnv() in env.ts — strips CLI launcher overrides and ancestor
// node_modules/.bin shimming. See env.ts for the rationale.
export function buildScheduleEnv(
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { TERM: 'xterm-256color' }
  for (const [k, v] of Object.entries(source)) {
    if (
      k === 'CLAUDECODE' ||
      k.startsWith('CLAUDE_CODE_') ||
      k.startsWith('CODEX_') ||
      k.startsWith('OPENCODE_') ||
      k === 'AI_AGENT' ||
      k === 'NO_COLOR'
    ) {
      continue
    }
    env[k] = v
  }
  if (typeof env.PATH === 'string') {
    env.PATH = env.PATH
      .split(':')
      .filter((p) => !/(^|\/)node_modules\/\.bin(\/|$)/.test(p))
      .join(':')
  }
  return env
}

/**
 * Compute the delay until the next fire of a schedule, in ms.
 *
 * A schedule that has never run waits the full interval before firing for
 * the first time — otherwise creating a "daily summary" schedule would
 * immediately spawn one, which is not the user's intent (they have a
 * "Run now" button for that).
 */
export function computeRescheduleDelay(
  s: Pick<Schedule, 'intervalMinutes' | 'lastRunAt'>,
  now: number = Date.now(),
): number {
  const intervalMs = Math.max(60_000, s.intervalMinutes * 60_000)
  if (!s.lastRunAt) return intervalMs
  const elapsed = now - s.lastRunAt
  return Math.max(1000, intervalMs - elapsed)
}

const MAX_ERROR_LEN = 400
const MAX_RUN_MS = 2 * 60 * 60 * 1000
// Node's setTimeout overflows past 2^31-1 ms (~24.8 days) and fires
// immediately, which would make a monthly schedule run in a tight loop.
const MAX_TIMEOUT_MS = 2 ** 31 - 1

export class SchedulerManager extends EventEmitter {
  private timers = new Map<string, NodeJS.Timeout>()
  private running = new Set<string>()
  private getSettings: () => Promise<Settings>
  private isProjectAllowed: (projectPath: string) => Promise<boolean>
  /** In-process serialization of read/modify/write cycles on schedules.json. */
  private writeChain: Promise<void> = Promise.resolve()

  constructor(
    getSettings: () => Promise<Settings>,
    isProjectAllowed: (projectPath: string) => Promise<boolean> = async () =>
      true,
  ) {
    super()
    this.getSettings = getSettings
    this.isProjectAllowed = isProjectAllowed
  }

  /**
   * Serialize all mutations so concurrent saves never race the read-modify-write
   * on schedules.json. Callers that only read can skip this.
   */
  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(fn, fn)
    // Swallow the result in the chain so one failure doesn't break the next caller.
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  async list(): Promise<Schedule[]> {
    const data = await readFile()
    return data.schedules.flatMap((s) => {
      try {
        return [validateSchedule(s)]
      } catch {
        return []
      }
    })
  }

  save(input: Schedule): Promise<Schedule> {
    return this.withLock(async () => {
      const data = await readFile()
      const validated = validateSchedule(input)
      const schedule: Schedule = validated.id
        ? validated
        : { ...validated, id: randomUUID(), createdAt: Date.now() }
      if (!schedule.createdAt) schedule.createdAt = Date.now()
      const idx = data.schedules.findIndex((s) => s.id === schedule.id)
      if (idx >= 0) data.schedules[idx] = schedule
      else data.schedules.push(schedule)
      await writeFile(data)
      this.reschedule(schedule)
      return schedule
    })
  }

  delete(id: string): Promise<void> {
    return this.withLock(async () => {
      const data = await readFile()
      data.schedules = data.schedules.filter((s) => s.id !== id)
      await writeFile(data)
      this.cancel(id)
    })
  }

  async startAll(): Promise<void> {
    for (const s of await this.list()) this.reschedule(s)
  }

  stopAll(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }

  /** Reset a schedule's next-fire timer based on its current config. */
  private reschedule(s: Schedule): void {
    this.cancel(s.id)
    if (!s.enabled) return
    this.armTimer(s.id, computeRescheduleDelay(s))
  }

  /** Arm the fire timer, chaining shorter timers past the setTimeout limit. */
  private armTimer(id: string, delay: number): void {
    if (delay > MAX_TIMEOUT_MS) {
      const timer = setTimeout(() => {
        this.armTimer(id, delay - MAX_TIMEOUT_MS)
      }, MAX_TIMEOUT_MS)
      this.timers.set(id, timer)
      return
    }
    const timer = setTimeout(() => {
      void this.fire(id)
    }, delay)
    this.timers.set(id, timer)
  }

  private cancel(id: string): void {
    const t = this.timers.get(id)
    if (t) {
      clearTimeout(t)
      this.timers.delete(id)
    }
  }

  /** Fire a single schedule now (also called by the timer). */
  async fire(id: string): Promise<void> {
    // Snapshot the schedule outside the lock — child spawn doesn't need to
    // hold the file lock, and the result-write is serialized separately.
    const raw = (await readFile()).schedules.find((x) => x.id === id)
    if (!raw) return
    let snapshot: Schedule
    try {
      snapshot = validateSchedule(raw)
    } catch {
      this.cancel(id)
      return
    }
    if (!snapshot.enabled) {
      this.emit('skipped', { id, reason: 'disabled' })
      return
    }
    if (this.running.has(id)) {
      this.reschedule(snapshot)
      this.emit('skipped', { id, reason: 'already running' })
      return
    }

    this.running.add(id)
    this.emit('started', { id })

    let exitCode: number | null = null
    let stderrTail = ''
    let spawnError: string | null = null
    // Session continuity: a freshly-minted id we created this run (persist on
    // success), and whether we resumed an existing one (forget it on failure).
    let createdSessionId: string | undefined
    let didResume = false

    try {
      const stat = await fs.stat(snapshot.projectPath)
      if (!stat.isDirectory())
        throw new Error(`Not a directory: ${snapshot.projectPath}`)
      if (!(await this.isProjectAllowed(snapshot.projectPath))) {
        throw new Error('Project is not registered in ShellSight')
      }
      if (!(await isKnownProvider(snapshot.provider)))
        throw new Error(`Provider is disabled or unavailable: ${snapshot.provider}`)
      const settings = await this.getSettings()
      // Keep each automation on one conversation across runs instead of opening
      // a fresh chat every time. First run mints an id; later runs resume it.
      let session: { id: string; isNew: boolean } | undefined
      if (scheduleSupportsSession(snapshot.provider)) {
        if (snapshot.sessionId) {
          session = { id: snapshot.sessionId, isNew: false }
          didResume = true
        } else {
          createdSessionId = randomUUID()
          session = { id: createdSessionId, isNew: true }
        }
      }
      const { cmd, args } = await scheduleSpawnSpec(
        snapshot.provider,
        snapshot.prompt,
        settings,
        session,
      )
      const env = buildScheduleEnv()
      // Pin $PWD to the project dir. Some CLIs trust $PWD over getcwd(), so a
      // run inheriting the app's own launch directory would otherwise attribute
      // its session to the wrong project.
      env.PWD = snapshot.projectPath
      const child = spawn(cmd, args, {
        cwd: snapshot.projectPath,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let timedOut = false
      const timeout = setTimeout(() => {
        timedOut = true
        try {
          child.kill('SIGTERM')
        } catch {
          /* process may already be gone */
        }
      }, MAX_RUN_MS)
      child.stdout?.on('data', () => {
        /* ignore — the CLI writes its own session log */
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-MAX_ERROR_LEN)
      })
      exitCode = await new Promise<number | null>((resolve) => {
        let settled = false
        const done = (code: number | null) => {
          if (settled) return
          settled = true
          clearTimeout(timeout)
          resolve(code)
        }
        child.on('exit', (code) => done(code))
        child.on('error', (err) => {
          spawnError = String(err)
          done(null)
        })
      })
      if (timedOut) spawnError = `timed out after ${MAX_RUN_MS / 60000} minutes`
      this.emit('fired', { id, code: exitCode })
    } catch (err) {
      spawnError = String(err)
      this.emit('runError', { id, error: spawnError })
    } finally {
      this.running.delete(id)
    }

    // Persist the run result. Use the lock so we don't clobber a concurrent save.
    await this.withLock(async () => {
      const data = await readFile()
      const idx = data.schedules.findIndex((x) => x.id === id)
      // The schedule may have been deleted between snapshot and now; skip if gone.
      if (idx < 0) {
        this.cancel(id)
        return
      }
      const s = data.schedules[idx]
      s.lastRunAt = Date.now()
      s.nextRunAt = s.lastRunAt + s.intervalMinutes * 60_000
      s.lastExitCode = exitCode ?? -1
      if (exitCode === 0) {
        s.lastError = undefined
        // Remember the conversation we just started so the next run resumes it.
        if (createdSessionId) s.sessionId = createdSessionId
      } else {
        s.lastError = (spawnError || stderrTail || `exit ${exitCode}`).slice(
          -MAX_ERROR_LEN,
        )
        // A failed resume usually means the saved session is gone; forget it so
        // the next run starts fresh instead of failing forever.
        if (didResume) s.sessionId = undefined
      }
      data.schedules[idx] = s
      await writeFile(data)
      this.reschedule(s)
    })
    this.emit('completed', { id })
  }
}
