# Adding the README screenshot

ShellSight can't screenshot itself from CI (macOS blocks screen capture without
the Screen Recording permission), so the hero image is added by hand once.

## Capture

1. Open ShellSight with a couple of projects expanded and a session running, so the
   shot shows the sidebar **and** a live TUI pane.
2. **Use a clean / demo state** — the screenshot is public. Avoid project names,
   paths, or terminal output you don't want the world to see. Consider opening a
   throwaway project for the shot.
3. Capture just the window: press **⌘⇧4**, then **Space**, then click the
   ShellSight window. (Hold **Option** while clicking to drop the drop-shadow.)
4. Save/rename the file to **`docs/screenshot.png`** in this repo.

## Wire it in

The README currently shows `docs/logo.png` as a placeholder hero. Once you've
saved a real `docs/screenshot.png`, uncomment the image line near the top of
`README.md`:

```markdown
![ShellSight](docs/screenshot.png)
```

That's it — GitHub renders it on the repo home page. (You can keep the logo
block above it or remove it, your call.)

## Optional: a GIF

A short GIF of clicking a session → the TUI resuming is even better for the
README. [Kap](https://getkap.co) or [Gifski](https://gif.ski) work well. Save it
as `docs/demo.gif` and reference it the same way.
