/**
 * Derives a short, human-meaningful session title from a shell command line.
 *
 * Returns `null` for noise (navigation, listing, clearing, etc.) so the caller
 * leaves the existing title alone rather than retitling on every keystroke-y
 * command. This is a heuristic, not an LLM — fast, offline, and predictable.
 */

const MAX_LEN = 48

// Commands too generic to name a session after — skip retitling on these.
const SKIP = new Set([
  'cd', 'ls', 'll', 'la', 'l', 'clear', 'cls', 'pwd', 'exit', 'logout',
  'c', 'z', 'fg', 'bg', 'jobs', 'history', 'reset', 'q', 'echo', 'true',
  'false', ':',
])

// Prefixes that wrap the real command — strip them and look past.
const PREFIXES = new Set([
  'sudo', 'command', 'nohup', 'time', 'env', 'exec', 'builtin', 'doas',
])

const PKG_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const EDITORS = new Set([
  'vim', 'nvim', 'vi', 'nano', 'emacs', 'code', 'cursor', 'subl', 'micro',
])
const INTERPRETERS = new Set([
  'python', 'python3', 'node', 'ruby', 'perl', 'deno', 'ts-node', 'tsx',
])
// Tools whose first sub-token is the meaningful verb (`git push`, `docker build`).
const SUBCOMMAND_TOOLS = new Set([
  'git', 'docker', 'kubectl', 'cargo', 'go', 'make', 'terraform', 'gh',
  'brew', 'pip', 'pip3', 'systemctl', 'apt', 'apt-get', 'gradle', 'mvn',
])

export function titleFromCommand(raw: string): string | null {
  const line = (raw.split('\n')[0] ?? '').trim()
  if (!line) return null

  let tokens = tokenize(line)
  // Drop leading env assignments (FOO=bar) and wrapper prefixes.
  while (
    tokens.length > 0 &&
    (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0]) || PREFIXES.has(tokens[0]))
  ) {
    tokens = tokens.slice(1)
  }
  if (tokens.length === 0) return null

  const cmd = baseName(tokens[0])
  if (!cmd || SKIP.has(cmd)) return null
  const args = tokens.slice(1)

  let title: string
  if (PKG_MANAGERS.has(cmd)) {
    const sub = args[0]
    if (sub === 'run' && args[1]) title = `${cmd} ${args[1]}`
    else if (sub && !sub.startsWith('-')) title = `${cmd} ${sub}`
    else title = cmd
  } else if (SUBCOMMAND_TOOLS.has(cmd)) {
    const sub = firstNonFlag(args)
    title = sub ? `${cmd} ${sub}` : cmd
  } else if (EDITORS.has(cmd) || INTERPRETERS.has(cmd)) {
    const file = lastNonFlag(args)
    title = file ? `${cmd} ${baseName(file)}` : cmd
  } else {
    const arg = firstNonFlag(args)
    title = arg ? `${cmd} ${baseName(arg)}` : cmd
  }

  return truncate(title.trim(), MAX_LEN)
}

/** Whitespace split that respects simple single/double quotes. */
function tokenize(line: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3] ?? '')
  }
  return out
}

function baseName(token: string): string {
  // Trim a trailing slash, then take the last path segment.
  const trimmed = token.replace(/\/+$/, '')
  const idx = trimmed.lastIndexOf('/')
  return idx === -1 ? trimmed : trimmed.slice(idx + 1)
}

function firstNonFlag(args: string[]): string | undefined {
  return args.find((a) => a.length > 0 && !a.startsWith('-'))
}

function lastNonFlag(args: string[]): string | undefined {
  for (let i = args.length - 1; i >= 0; i--) {
    if (args[i].length > 0 && !args[i].startsWith('-')) return args[i]
  }
  return undefined
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`
}
