#!/usr/bin/env python3
"""Compose ShellSight's app icon (build/icon-master.png, 1024x1024).

The brand mark is the coral scallop shell in src/renderer/assets/shellsight.png
(the same transparent art used in-app). This script composes that shell onto a
dark rounded square with a warm coral glow to produce the macOS Dock/Finder
icon. Edit the shell art, not this file, to change the mark. Build the .icns
with scripts/make-icon.sh.
"""
from __future__ import annotations
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = 1024
SS = 2
S = OUT * SS

CORAL_GLOW = (255, 137, 137, 95)   # warm glow tinted to the shell's coral
FG_SCALE = 0.70                    # shell size relative to the icon


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def base_bg() -> Image.Image:
    img = Image.new("RGB", (S, S), (12, 13, 17))
    px = img.load()
    for y in range(S):
        row = lerp((28, 30, 38), (10, 12, 16), y / S)
        for x in range(S):
            px[x, y] = row
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def glow(r, col) -> Image.Image:
    l = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    c = S // 2
    ImageDraw.Draw(l).ellipse([c - r, c - r, c + r, c + r], fill=col)
    return l.filter(ImageFilter.GaussianBlur(int(S * 0.10)))


def main() -> None:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    art_path = os.path.join(root, "src", "renderer", "assets", "shellsight.png")
    shell = Image.open(art_path).convert("RGBA")
    sw = int(S * FG_SCALE)
    shell = shell.resize((sw, sw), Image.LANCZOS)

    img = base_bg()
    img = Image.alpha_composite(img, glow(int(S * 0.26), CORAL_GLOW))

    fg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fg.paste(shell, ((S - sw) // 2, (S - sw) // 2), shell)
    img = Image.alpha_composite(img, fg)

    out_dir = os.path.join(root, "build")
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, "icon-master.png")
    img.resize((OUT, OUT), Image.LANCZOS).convert("RGBA").save(out)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
