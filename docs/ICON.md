# App icon

The ShellSight mark is a **coral scallop shell** — a play on *shell* (the
terminal) and *sight* (seeing every session at a glance), and a single bold
silhouette that stays recognizable down to 16px.

## Source of truth

The brand art is the transparent shell PNG at
`src/renderer/assets/shellsight.png` (also used in-app as the empty-state logo).
**Edit that file to change the mark.**

`scripts/make-icon.py` composes that shell onto a dark rounded square with a
warm coral glow to produce the macOS Dock/Finder icon — it reads the shell art,
so it never overwrites it.

## Regenerating

```sh
bash scripts/make-icon.sh
```

This writes `build/icon-master.png`, `build/icon.icns`, and `build/icon.png`
(the latter used in docs/README). Requires macOS (`sips` + `iconutil`) and
Python with Pillow.

The UI accent color defaults to coral (`#ff8989`) to match the mark; it's a
selectable setting (coral / amber / orange / violet / teal / rose).
