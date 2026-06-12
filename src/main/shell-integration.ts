import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { SHELLSIGHT_DIR } from './paths.js'

/**
 * Shell integration for ShellSight's own `shell` panes.
 *
 * We can't make a zsh emit command markers without touching the user's
 * dotfiles — unless we point `ZDOTDIR` at a directory we control. zsh reads
 * its startup files (`.zshenv`, then for login shells `.zprofile`, then
 * `.zshrc`, then `.zlogin`) from `$ZDOTDIR`. So we drop wrapper files there
 * that (a) source the user's *real* startup files so their PATH/prompt/aliases
 * still load, and (b) install `preexec`/`precmd` hooks that emit OSC 633
 * markers carrying the command line and exit code.
 *
 * This is the same ZDOTDIR technique VS Code and iTerm2 use. The wrapper
 * juggles `ZDOTDIR` carefully: it must stay pointed at our dir *while zsh is
 * still reading startup files* (so the next wrapper file is found), and only
 * be handed back to the user once setup is done.
 *
 * The markers are emitted as `OSC 633` so an unaware terminal (xterm.js here)
 * silently ignores them — see ShellMarkerParser, which only observes the
 * stream, never rewrites it.
 */

const ZSHENV = `# ShellSight shell integration (zsh) — do not edit; regenerated on launch.
# Bootstraps the user's real startup files, then installs command markers in
# .zshrc. See src/main/shell-integration.ts.
SHELLSIGHT_ZDOTDIR="$ZDOTDIR"
if [[ -z "$USER_ZDOTDIR" ]]; then
  USER_ZDOTDIR="$HOME"
fi
ZDOTDIR="$USER_ZDOTDIR"
[[ -f "$USER_ZDOTDIR/.zshenv" ]] && source "$USER_ZDOTDIR/.zshenv"
# A user .zshenv may relocate ZDOTDIR; capture that, then resume ours so zsh
# reads our .zprofile/.zshrc next.
USER_ZDOTDIR="$ZDOTDIR"
ZDOTDIR="$SHELLSIGHT_ZDOTDIR"
`

const ZPROFILE = `# ShellSight shell integration (zsh) — do not edit.
ZDOTDIR="$USER_ZDOTDIR"
[[ -f "$USER_ZDOTDIR/.zprofile" ]] && source "$USER_ZDOTDIR/.zprofile"
USER_ZDOTDIR="$ZDOTDIR"
ZDOTDIR="$SHELLSIGHT_ZDOTDIR"
`

const ZSHRC = `# ShellSight shell integration (zsh) — do not edit.
ZDOTDIR="$USER_ZDOTDIR"
[[ -f "$USER_ZDOTDIR/.zshrc" ]] && source "$USER_ZDOTDIR/.zshrc"
USER_ZDOTDIR="$ZDOTDIR"

# Emit OSC 633 markers so ShellSight can read the command line + exit code.
# 633;E = command about to run (the line as typed); 633;D = exit status.
if [[ -o interactive ]]; then
  autoload -Uz add-zsh-hook
  __shellsight_preexec() { printf '\\e]633;E;%s\\a' "$1" }
  __shellsight_precmd()  { printf '\\e]633;D;%s\\a' "$?" }
  add-zsh-hook preexec __shellsight_preexec
  add-zsh-hook precmd  __shellsight_precmd
fi

# Hand ZDOTDIR back to the user for the rest of the session (and any .zlogin,
# which zsh reads after .zshrc).
ZDOTDIR="$USER_ZDOTDIR"
unset SHELLSIGHT_ZDOTDIR
`

const FILES: Record<string, string> = {
  '.zshenv': ZSHENV,
  '.zprofile': ZPROFILE,
  '.zshrc': ZSHRC,
}

let cached: Promise<string> | null = null

/**
 * Ensure the zsh integration directory exists with up-to-date wrapper files,
 * and return its path. Idempotent and cached per process; safe to call on
 * every shell spawn.
 */
export function ensureZshIntegrationDir(): Promise<string> {
  if (cached) return cached
  cached = (async () => {
    const dir = join(SHELLSIGHT_DIR, 'shell-integration', 'zsh')
    await fs.mkdir(dir, { recursive: true })
    await Promise.all(
      Object.entries(FILES).map(([name, contents]) =>
        fs.writeFile(join(dir, name), contents, 'utf8'),
      ),
    )
    return dir
  })().catch((err) => {
    // Don't poison the cache on a transient failure — let the next spawn retry.
    cached = null
    throw err
  })
  return cached
}
