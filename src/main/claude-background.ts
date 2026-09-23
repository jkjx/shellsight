import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ClaudeBackgroundSession } from '../shared/types.js'
import { cleanEnv } from './env.js'

const execFileAsync = promisify(execFile)

interface ClaudeAgentEntry {
  id?: unknown
  kind?: unknown
  sessionId?: unknown
  status?: unknown
}

/**
 * Pull the background sessions out of `claude agents --json` output.
 * Interactive sessions (plain TUIs in some terminal) are skipped — only
 * background ones refuse `--resume`. Unparseable output yields [].
 */
export function parseBackgroundSessions(
  agentsJson: string,
): ClaudeBackgroundSession[] {
  let entries: unknown
  try {
    entries = JSON.parse(agentsJson)
  } catch {
    return []
  }
  if (!Array.isArray(entries)) return []
  const out: ClaudeBackgroundSession[] = []
  for (const entry of entries as ClaudeAgentEntry[]) {
    if (
      entry?.kind === 'background' &&
      typeof entry.sessionId === 'string' &&
      typeof entry.id === 'string' &&
      entry.id
    ) {
      out.push({
        sessionId: entry.sessionId,
        handle: entry.id,
        status: typeof entry.status === 'string' ? entry.status : undefined,
      })
    }
  }
  return out
}

/**
 * Pick the background-session handle (the short id `claude attach` takes) for
 * `sessionId` out of `claude agents --json` output. Returns null when the
 * session isn't running in the background or the output is unparseable.
 */
export function findBackgroundHandle(
  agentsJson: string,
  sessionId: string,
): string | null {
  return (
    parseBackgroundSessions(agentsJson).find((s) => s.sessionId === sessionId)
      ?.handle ?? null
  )
}

/**
 * Ask the Claude CLI which sessions are running in the background. Any failure
 * (old CLI without `agents`, timeout) returns [] so callers degrade to the
 * pre-background behaviour.
 */
export async function listClaudeBackgroundSessions(
  cmd: string,
): Promise<ClaudeBackgroundSession[]> {
  try {
    const { stdout } = await execFileAsync(cmd, ['agents', '--json'], {
      timeout: 3000,
      maxBuffer: 1024 * 1024,
      env: cleanEnv(process.env),
    })
    return parseBackgroundSessions(stdout)
  } catch {
    return []
  }
}

/**
 * A Claude session that is still running as a background session can't be
 * `--resume`d — the CLI refuses with "is running as a background session".
 * Returns its handle so the caller can `claude attach` instead, else null.
 */
export async function claudeBackgroundHandle(
  cmd: string,
  sessionId: string,
): Promise<string | null> {
  const sessions = await listClaudeBackgroundSessions(cmd)
  return sessions.find((s) => s.sessionId === sessionId)?.handle ?? null
}

/** Stop a background session (`claude stop`). The conversation is kept. */
export async function stopClaudeBackgroundSession(
  cmd: string,
  sessionId: string,
): Promise<void> {
  const handle = await claudeBackgroundHandle(cmd, sessionId)
  if (!handle) return // already stopped
  await execFileAsync(cmd, ['stop', handle], {
    timeout: 10_000,
    env: cleanEnv(process.env),
  })
}
