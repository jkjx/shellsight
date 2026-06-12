# Security review (pre-open-source)

Scope: a focused pass over ShellSight's attack surface before making the repo
public — process spawning, IPC, filesystem access, Electron hardening, and the
auto-updater. Date: initial v0.3 review.

## Threat model

ShellSight is a local, single-user developer tool. It does **not** load remote web
content, accept network input, or run a server. The renderer is trusted in the
sense that it only ever displays the local bundle. The main realistic risks are:
(a) a bug that lets attacker-influenced data (a crafted session file, a hostile
id, terminal output) escalate to file deletion or code execution, and (b) weak
Electron defaults that would matter if a renderer compromise ever occurred.

## Findings & resolutions

### Fixed in this review

- **Path traversal in `ClaudeStore.deleteSession` (latent).** The session id was
  interpolated straight into a filesystem path (`join(dir, \`${id}.jsonl\`)`).
  Real ids are UUIDs, but the IPC layer accepted any string, so an id containing
  `../` could have escaped the projects dir. **Fix:** added `isSafeSessionId()`
  (whitelist `[A-Za-z0-9._-]`, reject `.`/`..`/oversized) and applied it both in
  `deleteSession` and at the `sessions:delete` IPC boundary. Unit-tested.

### Already sound (verified)

- **No remote content.** The window uses `loadFile` (prod) / localhost (dev) —
  never remote URLs. `setWindowOpenHandler` denies all `window.open` and routes
  external links to the system browser.
- **Context isolation on, node integration off.** `contextIsolation: true`,
  `nodeIntegration: false`, and `sandbox: true`. The renderer reaches main only
  through the explicit, typed `contextBridge` API — no `require`, no Node
  globals. Browser permission checks and requests are denied by default.
- **Strict Content-Security-Policy.** The renderer allows its own scripts,
  styles, images, and fonts only. External navigation is denied and safe
  `http`, `https`, and `mailto` links open in the system browser.
- **No shell injection in spawns.** `pty.spawn` and the scheduler pass argv
  arrays (never a shell string). User-entered launch flags are tokenized into
  argv, so `claudeArgs` can't inject a second command. The one intentional shell
  path is the `shell` *provider*, where the user explicitly runs their own
  command — equivalent to typing it in a terminal.
- **Env sanitization.** Child CLIs get a cleaned env (`CLAUDE_CODE_*`, `CODEX_*`,
  `OPENCODE_*`, `AI_AGENT` stripped; ancestor `node_modules/.bin` removed from
  PATH). The login-shell PATH probe runs a fixed literal command — no injection.
- **IPC handlers are wrapped.** Every `ipcMain.handle` runs through a try/catch
  wrapper that logs in main and returns a clean error, so a handler throw can't
  crash the renderer bridge.
- **Provider storage is read-only.** ShellSight never writes Claude/Codex/OpenCode
  session files. ShellSight-specific state is stored under `~/.shellsight/`.
- **IPC payloads are validated.** Settings, workspace panes, pty starts,
  schedules, common string inputs, pty event channels, and
  notifications are bounded and validated in the main process before use.
  IPC calls and events are accepted only from ShellSight's active renderer.
- **Project-scoped IPC is allowlisted.** File explorer operations, PTY starts,
  schedules, workspace restore, and session mutations are limited to projects
  and sessions ShellSight already knows about. New arbitrary project paths must
  come from the native folder picker before they can be added.
- **Explorer filesystem mutations are guarded.** Project-relative paths are
  checked lexically and via realpath, symlink escapes are rejected, overwrites
  are rejected, directory self/descendant moves and copies are rejected, and
  batch moves validate every item before the first rename.
- **Custom provider definitions are bounded.** Commands, args, SVG icons, and
  color fields are length-limited; icon colors are restricted to simple color
  tokens so they cannot smuggle CSS side effects.
- **Scheduler runs are bounded.** Runs validate their project directory, reject
  unsupported providers, avoid overlapping executions for the same schedule,
  and time out after two hours.

## Auto-updater

`electron-updater` pulls from this repo's GitHub Releases over HTTPS and verifies
the update signature/blockmap. Releases are signed and notarized by CI.
