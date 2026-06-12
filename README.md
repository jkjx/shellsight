<p align="center">
  <img src="docs/logo.png" alt="ShellSight" width="120" />
</p>

<h1 align="center">ShellSight</h1>

<p align="center">
  <a href="https://github.com/jkjx/shellsight/actions/workflows/ci.yml"><img src="https://github.com/jkjx/shellsight/actions/workflows/ci.yml/badge.svg" alt="ci" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license: MIT" /></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/platform-macOS-blue.svg" alt="platform: macOS" /></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/Windows%20%7C%20Linux-experimental-orange.svg" alt="Windows and Linux: experimental" /></a>
</p>

A desktop GUI for **Claude Code**, **Codex**, **OpenCode**, and **Kilo Code** — and any other agent CLI you add as a custom provider. The center pane is the **real CLI TUI** running in a pty — every slash command works natively, today and forever. Around it, a T3-style sidebar reading directly from each provider's native session storage so projects and sessions persist across ShellSight and the underlying CLIs.

<p align="center">
  <img src="docs/screenshot.png" alt="ShellSight — a session sidebar across Claude, Codex, OpenCode, Kilo, and Shell, with a file explorer" width="900" />
</p>

> **Status:** v0.3, macOS-first, early. Expect rough edges.

## Why

Every agent CLI has the same problem: the TUI is the canonical experience, but
managing a dozen sessions across several different CLIs from a terminal
multiplexer is rough. Existing GUI wrappers re-implement the chat loop on top of
an SDK, which means every CLI update breaks them and slash commands disappear.

ShellSight takes the opposite bet: keep the TUI **exactly as the CLI ships it** —
real pty, real keybindings, real `/resume`, real MCP — and add a sidebar on top
that reads each provider's native session files. New CLI features Just Work
because ShellSight doesn't intermediate the protocol.

## What it does

- **Multi-provider sidebar** — Claude (`~/.claude/projects/*.jsonl`), Codex (`~/.codex/sessions/.../*.jsonl`), OpenCode (`~/.local/share/opencode/opencode.db`), Kilo Code (`~/.local/share/kilo/kilo.db`). Sessions appear no matter how they were created.
- **Custom providers** — point ShellSight at *any* agent CLI: set its launch command, resume/prompt flags, and icon in **Settings → Providers**, and it runs in the same real-TUI pane (and can be scheduled). The built-ins are just preconfigured entries of the same mechanism.
- **Click any session → resumes it** in the embedded TUI with full slash command support
- **+ New session** → provider picker (Claude / Codex / OpenCode / Kilo / Shell + your custom providers), runs in any tracked project's cwd
- **Search** (⌘K) across projects and sessions
- **Right-click** context menus to archive/rename/delete sessions and projects
- **Drag-and-drop** project reordering, persisted across launches
- **Schedules** — fire `claude -p "…"` / `codex exec "…"` / `opencode run "…"` (or any provider's prompt command) on an interval; results show up as normal sessions in the sidebar
- **Live updates** via filesystem watcher — sessions started in any CLI appear instantly

## What it deliberately does **not** do

- Built-in agent or zero-CLI mode — ShellSight is a chrome around real CLIs, not a replacement
- Office/document generation, remote chat platforms, team features (use AionUi or Multica for those)
- Cron expressions (interval-only for now)

## Requirements

- **macOS 13+** (Apple Silicon or Intel) — the primary, signed & notarized target
- **Windows / Linux** — the release pipeline also produces (unsigned) NSIS and AppImage builds, but they are **experimental and not yet CI-tested**; expect rough edges (reports welcome)
- At least one agent CLI on your `PATH`: [Claude Code](https://claude.com/product/claude-code), [Codex CLI](https://developers.openai.com/codex/cli), [OpenCode](https://opencode.ai), [Kilo Code](https://kilo.ai) — or any other CLI you wire up as a custom provider
- Node.js 20+ only if you build from source

## Install

1. Download `ShellSight-<version>-arm64.dmg` (Apple Silicon) from the [Releases page](https://github.com/jkjx/shellsight/releases).
2. Open the `.dmg` and drag **ShellSight** to **Applications**.
3. **First launch** — early builds aren't code-signed yet, so macOS Gatekeeper blocks the first open. Clear the quarantine flag once:

   ```bash
   xattr -dr com.apple.quarantine /Applications/ShellSight.app
   ```

   Then open ShellSight normally. (Signed & notarized builds — no prompt — will ship once code signing is set up.)

> **Intel Macs:** only an Apple Silicon build is published right now. Intel users can [run from source](#run-it-development) for the moment.

> **Windows / Linux (experimental):** the build pipeline also produces an unsigned `.exe` (NSIS) and `.AppImage`, but they aren't published yet and aren't CI-tested — some behavior is macOS-tuned. Build from source if you want to try them.

ShellSight can't find your CLIs? It resolves your login shell's `PATH` at startup, so anything that works in your terminal should work — but if a tool lives somewhere unusual, set its full path in **Settings → Providers**.

## Run it (development)

```bash
npm install        # postinstall rebuilds node-pty + better-sqlite3 against Electron's Node
npm run dev        # launches the app
```

If native builds fail, install Xcode Command Line Tools:

```bash
xcode-select --install
```

## Package a local test build

```bash
npm run package:arm64   # macOS Apple Silicon .dmg
npm run package:win     # Windows NSIS .exe (experimental, unsigned)
npm run package:linux   # Linux .AppImage (experimental)
```

Local test builds are not release artifacts. Published releases must pass the
signed and notarized GitHub Actions workflow described in
[`docs/RELEASE.md`](./docs/RELEASE.md).

### Releases + auto-update

Releases are cut by **pushing a version tag** — the [`release` workflow](.github/workflows/release.yml) then verifies, signs, notarizes, and publishes Apple Silicon and Intel `.dmg` installers plus `.zip` auto-update payloads:

```bash
npm version patch      # bumps package.json and creates the matching git tag
git push --follow-tags # triggers .github/workflows/release.yml
```

See [`docs/RELEASE.md`](./docs/RELEASE.md) for Apple Developer setup, required
GitHub secrets, and the release checklist.

`electron-updater` is wired against this repo's Releases: the running app polls for updates 30 s after launch and every 4 h, and shows a banner when one is downloaded (restart applies it).

## Architecture

```
~/.claude/projects/<encoded-cwd>/<uuid>.jsonl     ← Claude's session log
~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl      ← Codex's session log
~/.local/share/opencode/opencode.db               ← OpenCode's SQLite DB
~/.local/share/kilo/kilo.db                       ← Kilo Code's SQLite DB
~/.shellsight/projects.json                          ← ShellSight's project metadata (names, order, archive flags)
~/.shellsight/sessions/<provider>__<uuid>.json       ← per-session UI state
~/.shellsight/settings.json                          ← ShellSight settings
~/.shellsight/schedules.json                         ← scheduled tasks
```

ShellSight reads each provider's native storage but never writes to it. All ShellSight-specific state lives in `~/.shellsight/` as plain JSON — safe to delete, safe to back up.

```
┌─────────────────────────────────────────────────────────┐
│                  Electron Main Process                  │
│   PtyManager  ──spawn──▶  claude/codex/opencode/kilo/…  │
│   SessionStores (Claude jsonl · Codex jsonl · OpenCode/Kilo sqlite) │
│   SchedulerManager  ──interval──▶ non-interactive runs  │
│   Watcher     ──chokidar──▶ all backing stores          │
└──────────┬──────────────────────────────┬───────────────┘
           │ IPC (contextBridge)          │ IPC events
           ▼                              ▼
        Renderer (React) — Sidebar + xterm.js terminal pane
```

The renderer never touches the filesystem. The main process is the only thing that talks to disk or to the CLIs.

## File layout

```
src/
├── main/
│   ├── stores/      # provider session adapters (claude.ts, codex.ts, opencode.ts, kilo.ts)
│   ├── pty.ts       # node-pty spawn per provider
│   ├── scheduler.ts # interval-based schedule runtime
│   ├── watcher.ts   # chokidar over every backing store
│   └── ipc.ts       # IPC + Electron entry wiring
├── preload/         # contextBridge exposing the typed ShellSightAPI
├── renderer/        # React + xterm.js
└── shared/          # types shared between main and renderer
```

## Privacy

ShellSight collects **no telemetry, no analytics, and no usage data**. There is no
account, no sign-in, and nothing is sent to any ShellSight-operated server (there
isn't one). All your state lives locally:

- Provider session files (`~/.claude`, `~/.codex`, `~/.local/share/opencode`, `~/.local/share/kilo`) — **read-only**, ShellSight never writes them
- `~/.shellsight/` — ShellSight's own project metadata, settings, and schedules (plain JSON; safe to delete)

The only outbound network request ShellSight itself makes is an **update check
against this repo's GitHub Releases** (every 4 h; disableable by building from
source). The CLIs you launch make their own network calls, exactly as they do
in a terminal — ShellSight doesn't proxy or inspect them.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the dev loop, code style, and the
short list of design choices we won't budge on. Issues and PRs welcome; please
file bugs via the issue template so they include the CLI version up-front
(that's >50% of the diagnosis on this kind of project).

If you find a security issue, **do not open a public issue** — see
[SECURITY.md](./SECURITY.md).

## License

MIT — see [LICENSE](./LICENSE).
