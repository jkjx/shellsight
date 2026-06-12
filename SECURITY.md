# Security Policy

## Supported versions

ShellSight is pre-1.0. Only the latest release on the `main` branch receives
security fixes.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.

Instead, email the maintainers via GitHub's
[private vulnerability reporting](https://github.com/jkjx/shellsight/security/advisories/new)
flow. We aim to acknowledge within 72 hours and patch within 14 days for
high-severity issues.

When reporting, include:

- A clear description of the issue and its impact
- Reproduction steps (a minimal test case if possible)
- The ShellSight version and macOS version
- Your suggested mitigation if you have one

## Scope

In scope:

- Renderer-process code execution, sandbox escape, or context isolation
  bypass
- Arbitrary file read/write outside `~/.shellsight/` and provider-native
  session dirs
- Malicious schedule payloads that escalate beyond a normal CLI invocation
- MCP server config injection that can escalate privileges
- Auto-updater integrity issues

Out of scope:

- Issues that require an already-compromised CLI binary on the user's PATH
- Issues that require the user to deliberately enter a malicious shell
  command into a schedule (this is equivalent to running it in a terminal)
- Crashes that are merely DoS within ShellSight itself with no privilege
  implications

## Hardening notes

ShellSight follows these defaults:

- `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on
  the renderer; browser permission checks and requests are denied by default
- Renderer never touches disk — all FS access goes through typed IPC
- IPC payloads are validated in main and accepted only from ShellSight's active
  renderer; top-level navigation and new windows are denied
- Child CLI processes get a sanitized env (see `src/main/env.ts`) — parent
  CLI env leaks (`CLAUDE_CODE_*`, `CODEX_*`, `OPENCODE_*`) and ancestor
  `node_modules/.bin` entries are stripped
- Scheduler runs in `cwd: schedule.projectPath` with `stdio: 'pipe'` — no
  shell metacharacter expansion unless the user's `provider: 'shell'`
  schedule explicitly invokes a shell
