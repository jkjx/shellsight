import { spawn } from 'node:child_process'

const DELIM = '__SHELLSIGHT_PATH_START__'
const END = '__SHELLSIGHT_PATH_END__'

/**
 * Extract the PATH from the login-shell probe output. The interactive shell
 * may print rc-file noise (greetings, version banners) to stdout, so we wrap
 * the value in unique delimiters and slice between them.
 */
export function parseShellPathOutput(stdout: string): string | null {
  const start = stdout.indexOf(DELIM)
  const end = stdout.indexOf(END)
  if (start < 0 || end < 0 || end < start) return null
  const path = stdout.slice(start + DELIM.length, end).trim()
  return path || null
}

/**
 * Merge a resolved PATH into the current one: resolved entries first, then
 * any current entries not already present. Order-preserving and de-duplicated.
 */
export function mergePaths(
  resolved: string,
  current: string | undefined,
): string {
  const seen = new Set<string>()
  const merged: string[] = []
  for (const p of [...resolved.split(':'), ...(current ?? '').split(':')]) {
    if (!p || seen.has(p)) continue
    seen.add(p)
    merged.push(p)
  }
  return merged.join(':')
}

export function buildShellPathProbeCommand(): string {
  return `printf '%s%s%s\\n' '${DELIM}' "$PATH" '${END}'`
}

/**
 * macOS/Linux GUI apps launched from Finder/Dock inherit only the minimal
 * launchd PATH (/usr/bin:/bin:/usr/sbin:/sbin) — they do NOT source the
 * user's shell rc files. So `claude`, `codex`, `opencode`, Homebrew bins,
 * and npm-global bins are invisible. We probe the user's login+interactive
 * shell once at startup to recover the real PATH.
 *
 * Returns null on Windows (PATH inheritance works differently) or if the
 * probe fails / times out.
 */
export async function resolveLoginShellPath(): Promise<string | null> {
  if (process.platform === 'win32') return null
  const shell = process.env.SHELL || '/bin/zsh'
  // `-i` interactive (sources .zshrc/.bashrc), `-l` login (sources .zprofile);
  // most PATH edits live in the interactive rc. CRITICAL: stdin is ignored
  // (→ /dev/null) so an interactive shell can't block reading input, and we
  // use a generous timeout — a slow rc (nvm/conda/etc.) was hitting the old
  // 5s cap and leaving PATH unpatched. SIGKILL on timeout so we never hang.
  const cmd = buildShellPathProbeCommand()
  const out = await probeShell(shell, ['-ilc', cmd], 10_000)
  return out ? parseShellPathOutput(out) : null
}

function probeShell(
  shell: string,
  args: string[],
  timeoutMs: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const finish = (val: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(val)
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(shell, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      resolve(null)
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      finish(null)
    }, timeoutMs)
    child.stdout?.on('data', (d: Buffer) => {
      out += d.toString('utf8')
    })
    child.on('error', () => finish(null))
    child.on('close', () => finish(out))
  })
}

/**
 * Probe the login shell and merge its PATH into process.env.PATH so every
 * child CLI we later spawn can find its binary. No-op if the probe fails —
 * we keep whatever PATH we already had.
 */
export async function applyLoginShellPath(): Promise<void> {
  const resolved = await resolveLoginShellPath()
  if (!resolved) {
    console.warn('[shell-path] could not resolve PATH from the login shell')
    return
  }
  process.env.PATH = mergePaths(resolved, process.env.PATH)
}
