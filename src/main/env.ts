/**
 * Strip parent-process env vars that would confuse child CLIs.
 *
 * Two classes of problem:
 *
 * 1. **Stale `node_modules/.bin` in PATH.** Modern `npm run` walks every
 *    ancestor directory and prepends each `node_modules/.bin/` to PATH.
 *    If the user has an older copy of, say, `@anthropic-ai/claude-code`
 *    installed in any ancestor's `node_modules/`, its bin shim shadows
 *    the global `claude` binary — so ShellSight spawns the wrong (old)
 *    version, which crashes with `Cannot read properties of null
 *    (reading 'alwaysThinking')`. We filter those PATH entries out.
 *
 * 2. **Parent-process CLI env leaks.** If ShellSight was launched from
 *    inside a running Claude/Codex/OpenCode session, the parent CLI's
 *    private env vars (CLAUDE_CODE_*, CLAUDECODE, CODEX_*, etc.) leak
 *    in. Children that re-read these get into half-attached states.
 *    `NO_COLOR` can leak from a host app too, suppressing colors inside
 *    ShellSight even though its embedded terminal supports them. We strip
 *    these launcher-specific overrides so every child CLI starts fresh.
 */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(env)) {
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
    out[k] = v
  }
  if (typeof out.PATH === 'string') {
    out.PATH = out.PATH
      .split(':')
      .filter((p) => !/(^|\/)node_modules\/\.bin(\/|$)/.test(p))
      .join(':')
  }
  return out
}
