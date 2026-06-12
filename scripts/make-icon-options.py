#!/usr/bin/env python3
"""Render candidate app icons (4 directions x 3 palettes) to build/options/.

Drawn at 2x and downsampled (LANCZOS) for clean edges. Flame is a proper
asymmetric two-tone shape, not a droplet.
"""
from __future__ import annotations
import math, os
from PIL import Image, ImageDraw, ImageFilter

OUT = 384
SS = 2
S = OUT * SS

METAL = (70, 76, 90)
METAL_HI = (120, 130, 150)
CREAM = (255, 246, 228)

# palette: glass_top, glass_bot, glow(rgba), frame, flame_outer, flame_inner
PALETTES = {
    "amber": ((248, 198, 120), (236, 150, 70), (250, 180, 90, 165), METAL, (255, 200, 110), CREAM),
    "ember": ((255, 158, 84), (226, 92, 52), (255, 130, 70, 175), (60, 50, 52), (255, 170, 90), (255, 240, 210)),
    "cool":  ((150, 214, 214), (74, 158, 170), (120, 200, 210, 150), (54, 64, 78), (190, 240, 240), (245, 255, 255)),
}


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def base_bg():
    img = Image.new("RGB", (S, S), (12, 14, 18))
    top, bot = (26, 30, 38), (10, 12, 16)
    px = img.load()
    for y in range(S):
        row = lerp(top, bot, y / S)
        for x in range(S):
            px[x, y] = row
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def glow(cx, cy, r, color):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    return layer.filter(ImageFilter.GaussianBlur(int(S * 0.10)))


def flame(layer, cx, base_y, h, w, outer, inner):
    """Asymmetric two-tone flame: bulb bottom, curling pointed tip."""
    def shape(scale, color, sway):
        hh, ww = h * scale, w * scale
        pts = []
        # left side up to tip
        pts += [
            (cx - ww * 0.95, base_y - hh * 0.15),
            (cx - ww * 0.75, base_y - hh * 0.55),
            (cx - ww * 0.20, base_y - hh * 0.85),
            (cx + sway, base_y - hh),            # tip (swayed)
            (cx + ww * 0.40, base_y - hh * 0.80),
            (cx + ww * 0.85, base_y - hh * 0.45),
            (cx + ww * 0.95, base_y - hh * 0.10),
        ]
        tmp = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        td = ImageDraw.Draw(tmp)
        td.polygon(pts, fill=color + (255,))
        # rounded bulb bottom
        td.ellipse([cx - ww, base_y - hh * 0.25, cx + ww, base_y + hh * 0.30], fill=color + (255,))
        return tmp
    layer.alpha_composite(shape(1.0, outer, w * 0.10))
    layer.alpha_composite(shape(0.55, inner, w * 0.06))


def finish(img, name):
    os.makedirs(os.path.join(ROOT, "build", "options"), exist_ok=True)
    img.resize((OUT, OUT), Image.LANCZOS).save(os.path.join(ROOT, "build", "options", name))
    print("wrote", name)


def draw_A(pal):  # hurricane shellsight
    gt, gb, gl, fr, fo, fi = pal
    img = base_bg()
    cx = S // 2
    img = Image.alpha_composite(img, glow(cx, int(S * 0.55), int(S * 0.26), gl))
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    lw = int(S * 0.020)
    d.arc([cx - int(S * 0.10), int(S * 0.13), cx + int(S * 0.10), int(S * 0.27)], 200, 340, fill=METAL_HI, width=lw)
    d.rounded_rectangle([cx - int(S * 0.13), int(S * 0.24), cx + int(S * 0.13), int(S * 0.31)], radius=int(S * 0.02), fill=fr)
    d.rounded_rectangle([cx - int(S * 0.05), int(S * 0.20), cx + int(S * 0.05), int(S * 0.25)], radius=int(S * 0.015), fill=fr)
    gy, gr = int(S * 0.55), int(S * 0.17)
    gl_img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(gl_img)
    for i in range(gr, 0, -1):
        gd.ellipse([cx - i, gy - i, cx + i, gy + i], fill=lerp(gt, gb, 1 - i / gr) + (255,))
    layer = Image.alpha_composite(layer, gl_img)
    d = ImageDraw.Draw(layer)
    d.arc([cx - int(S * 0.20), int(S * 0.33), cx + int(S * 0.20), int(S * 0.78)], 110, 250, fill=fr, width=lw)
    d.arc([cx - int(S * 0.20), int(S * 0.33), cx + int(S * 0.20), int(S * 0.78)], 290, 70, fill=fr, width=lw)
    flame(layer, cx, gy + int(S * 0.05), int(S * 0.15), int(S * 0.05), fo, fi)
    ImageDraw.Draw(layer).rounded_rectangle([cx - int(S * 0.15), int(S * 0.74), cx + int(S * 0.15), int(S * 0.80)], radius=int(S * 0.02), fill=fr)
    return Image.alpha_composite(img, layer)


def draw_B(pal):  # paper shellsight
    gt, gb, gl, fr, fo, fi = pal
    img = base_bg()
    cx, cy = S // 2, int(S * 0.52)
    img = Image.alpha_composite(img, glow(cx, cy, int(S * 0.28), gl))
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.line([(cx, int(S * 0.16)), (cx, int(S * 0.24))], fill=METAL_HI, width=int(S * 0.012))
    d.rounded_rectangle([cx - int(S * 0.07), int(S * 0.22), cx + int(S * 0.07), int(S * 0.27)], radius=int(S * 0.015), fill=fr)
    bl, br, bt, bb = cx - int(S * 0.20), cx + int(S * 0.20), int(S * 0.27), int(S * 0.74)
    body = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bp = body.load()
    for y in range(bt, bb):
        row = lerp(gt, gb, (y - bt) / (bb - bt)) + (255,)
        for x in range(bl, br):
            bp[x, y] = row
    bmask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(bmask).ellipse([bl, bt, br, bb], fill=255)
    layer.paste(body, (0, 0), bmask)
    d = ImageDraw.Draw(layer)
    for fy in (0.36, 0.46, 0.56, 0.66):
        yy = int(S * fy)
        frac = ((1 - ((yy - (bt + bb) / 2) / ((bb - bt) / 2)) ** 2)) if (bb - bt) else 0
        half = int((frac ** 0.5) * (br - bl) / 2) if frac > 0 else 0
        d.line([(cx - half, yy), (cx + half, yy)], fill=(110, 70, 40, 110), width=int(S * 0.006))
    d.rounded_rectangle([cx - int(S * 0.06), int(S * 0.72), cx + int(S * 0.06), int(S * 0.77)], radius=int(S * 0.012), fill=fr)
    d.line([(cx, int(S * 0.77)), (cx, int(S * 0.83))], fill=gb, width=int(S * 0.01))
    return Image.alpha_composite(img, layer)


def draw_C(pal):  # minimal flame
    gt, gb, gl, fr, fo, fi = pal
    img = base_bg()
    cx, cy = S // 2, int(S * 0.55)
    img = Image.alpha_composite(img, glow(cx, cy, int(S * 0.24), (gl[0], gl[1], gl[2], 205)))
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(layer).arc([cx - int(S * 0.22), cy - int(S * 0.22), cx + int(S * 0.22), cy + int(S * 0.22)], 0, 360, fill=gt + (90,), width=int(S * 0.01))
    flame(layer, cx, cy + int(S * 0.13), int(S * 0.30), int(S * 0.105), fo, fi)
    return Image.alpha_composite(img, layer)


def draw_D(pal):  # flat bold shellsight
    gt, gb, gl, fr, fo, fi = pal
    amber = gt
    img = base_bg()
    cx = S // 2
    img = Image.alpha_composite(img, glow(cx, int(S * 0.52), int(S * 0.24), (gl[0], gl[1], gl[2], 120)))
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.arc([cx - int(S * 0.09), int(S * 0.15), cx + int(S * 0.09), int(S * 0.28)], 200, 340, fill=amber, width=int(S * 0.024))
    d.rounded_rectangle([cx - int(S * 0.16), int(S * 0.26), cx + int(S * 0.16), int(S * 0.33)], radius=int(S * 0.02), fill=amber)
    d.rounded_rectangle([cx - int(S * 0.16), int(S * 0.70), cx + int(S * 0.16), int(S * 0.77)], radius=int(S * 0.02), fill=amber)
    bl, br, bt, bb = cx - int(S * 0.15), cx + int(S * 0.15), int(S * 0.33), int(S * 0.70)
    d.rounded_rectangle([bl, bt, br, bb], radius=int(S * 0.03), fill=amber)
    inset = int(S * 0.035)
    d.rounded_rectangle([bl + inset, bt + inset, br - inset, bb - inset], radius=int(S * 0.02), fill=(14, 16, 20, 255))
    flame(layer, cx, int(S * 0.57), int(S * 0.17), int(S * 0.058), fo, fi)
    return Image.alpha_composite(img, layer)


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRECTIONS = {"A": draw_A, "B": draw_B, "C": draw_C, "D": draw_D}

if __name__ == "__main__":
    for key, fn in DIRECTIONS.items():
        for pname, pal in PALETTES.items():
            finish(fn(pal), f"{key}-{pname}.png")
