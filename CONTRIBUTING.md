# Contributing to ShellSight

Thanks for your interest. ShellSight is a small project — the goal is to keep it
focused and easy to reason about, not to become Yet Another IDE.

## Ground rules

- **Don't replace the CLIs.** ShellSight is chrome around real `claude` / `codex` /
  `opencode` processes. Anything that pretends to be those CLIs (mocked
  responses, simulated streaming, a "ShellSight provider") is out of scope.
- **Don't write to provider storage.** The Claude jsonl files, Codex rollouts,
  and OpenCode SQLite are sacred — we read them only.
- **Keep the data flow honest.** Renderer never touches disk. All filesystem
  and CLI work happens in the main process and crosses an explicit IPC channel.

## Dev loop

```bash
npm install         # rebuilds node-pty + better-sqlite3 against Electron
npm run dev         # launches the app with HMR for the renderer
npm run typecheck   # tsc on main + renderer
npm test            # vitest
npm run package     # produce a local .dmg
```

If `npm install` fails on native modules, install Xcode CLT:
`xcode-select --install`.

## Code style

- TypeScript strict mode. No `any`. Prefer narrow types over loose ones.
- No comments that restate what the code does. Comment **why** when the why
  isn't obvious (a workaround, a constraint, a non-trivial invariant).
- Small files over big ones. If a single file is editing 800+ lines, split it.
- Keep features behind real user wins, not hypothetical ones.

## Where to make changes

| Area | Where |
|------|-------|
| New provider session reader | `src/main/stores/<provider>.ts` implementing `SessionStore` |
| Pty / spawn behavior | `src/main/pty.ts` (and `env.ts` for env sanitization) |
| Scheduler logic | `src/main/scheduler.ts` |
| IPC channels | `src/main/ipc.ts` + matching method on `ShellSightAPI` in `src/shared/types.ts` + preload wiring |
| Settings and schedules UI | `src/renderer/components/*` |
| Terminal pane | `src/renderer/components/Terminal.tsx` |

## Pull requests

1. Fork + branch from `main`.
2. `npm run typecheck && npm test` must pass.
3. If you change provider storage parsing, add a fixture-driven test.
4. Keep the PR scoped to one logical change.
5. Describe the user-visible effect in one sentence at the top of the PR body.

## Reporting bugs

Open an issue with:

- The provider involved (Claude / Codex / OpenCode / Shell)
- The exact CLI version (`claude --version`, `codex --version`, etc.)
- The ShellSight version (`About` in the menu, or `package.json`)
- Steps to reproduce, plus what you expected vs. what happened
- Any output from the dev console (`Cmd+Opt+I`)

For Claude Code crashes that mention `alwaysThinking`, check that no ancestor
directory contains a stale `node_modules/@anthropic-ai/claude-code` — ShellSight
already filters `node_modules/.bin` from PATH, but a global shadow can still
trip the CLI on its own.

## Security issues

Don't open a public issue. See [SECURITY.md](./SECURITY.md).
