import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cleanEnv } from './env.js'

const execFileAsync = promisify(execFile)

interface ClaudeAgentEntry {
  id?: unknown
  kind?: unknown
  sessionId?: unknown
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
  let entries: unknown
  try {
    entries = JSON.parse(agentsJson)
  } catch {
    return null
  }
  if (!Array.isArray(entries)) return null
  for (const entry of entries as ClaudeAgentEntry[]) {
    if (
      entry?.kind === 'background' &&
      entry.sessionId === sessionId &&
      typeof entry.id === 'string' &&
      entry.id
    ) {
      return entry.id
    }
  }
  return null
}

/**
 * A Claude session that is still running as a background session can't be
 * `--resume`d — the CLI refuses with "is running as a background session".
 * Ask the CLI whether that's the case so the caller can `claude attach`
 * instead. Any failure (old CLI without `agents`, timeout) returns null and
 * the caller falls back to a plain resume.
 */
export async function claudeBackgroundHandle(
  cmd: string,
  sessionId: string,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(cmd, ['agents', '--json'], {
      timeout: 3000,
      maxBuffer: 1024 * 1024,
      env: cleanEnv(process.env),
    })
    return findBackgroundHandle(stdout, sessionId)
  } catch {
    return null
  }
}
