#!/usr/bin/env python3
"""Descall Dev icons, derived from the production icons (docs/desktop/dev-channel.md).

The Dev app (com.descall.app.dev) must never be mistaken for Descall in the taskbar, the Start
menu, the Dock or Alt+Tab, so its icon is the same mark with two changes:
  - the blue Descall mark is turned amber (the hue of every saturated blue pixel moves to
    DEV_HUE; the dark tile and the white dot stay), readable even at 16 px;
  - from 48 px up, an amber "DEV" pill sits on the bottom edge of the tile (letters drawn as
    shapes, so no font is needed and the output is the same on every machine).

Usage (from the repository root):
    python3 desktop/tools/icons/make_dev_icons.py            # writes desktop/app/src-tauri/icons/dev/*
    python3 desktop/tools/icons/make_dev_icons.py --check    # fails when the committed files are stale

Needs Pillow (pip install pillow). Sources: icons/icon.ico (every Windows size), icons/icon.png
and icons/icon.icns (1024 px master for the Mac sizes).
"""
from __future__ import annotations

import argparse
import colorsys
import hashlib
import io
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ICONS = os.path.normpath(os.path.join(HERE, "..", "..", "app", "src-tauri", "icons"))
OUT = os.path.join(ICONS, "dev")

DEV_HUE = 38 / 360.0  # amber (#F5A524 family)
PILL = (245, 165, 36, 255)
INK = (27, 29, 38, 255)  # the tile colour, for the letters and the pill rim
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
ICNS_SIZES = [16, 32, 64, 128, 256, 512, 1024]
LABEL_MIN = 48


def master() -> Image.Image:
    """The 1024 px image of the production .icns (Pillow opens it at its largest size)."""
    im = Image.open(os.path.join(ICONS, "icon.icns"))
    im.load()
    return im.convert("RGBA").resize((1024, 1024), Image.LANCZOS)


def tint(im: Image.Image) -> Image.Image:
    """Blue mark -> amber. Only saturated, bluish pixels move; alpha is kept."""
    px = im.load()
    out = Image.new("RGBA", im.size)
    po = out.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            hh, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if s > 0.35 and v > 0.25 and 0.50 < hh < 0.80:
                nr, ng, nb = colorsys.hsv_to_rgb(DEV_HUE, min(1.0, s * 1.05), min(1.0, v * 1.02))
                po[x, y] = (round(nr * 255), round(ng * 255), round(nb * 255), a)
            else:
                po[x, y] = (r, g, b, a)
    return out


def _letters(draw: ImageDraw.ImageDraw, x0: float, y0: float, cap: float, stroke: float) -> None:
    """D, E, V as filled shapes; cap = letter height, stroke = bar thickness."""
    wide = cap * 0.72
    gap = cap * 0.22
    # D: a stem and a half-rounded bowl, hollowed with the pill colour.
    draw.rounded_rectangle([x0, y0, x0 + wide, y0 + cap], radius=cap * 0.42, fill=INK)
    draw.rectangle([x0, y0, x0 + wide * 0.5, y0 + cap], fill=INK)
    inner = [x0 + stroke, y0 + stroke, x0 + wide - stroke, y0 + cap - stroke]
    draw.rounded_rectangle(inner, radius=max(1, cap * 0.42 - stroke), fill=PILL)
    draw.rectangle([x0 + stroke, y0 + stroke, x0 + (wide - stroke) * 0.5, y0 + cap - stroke], fill=PILL)
    # E: stem + three bars.
    x1 = x0 + wide + gap
    ew = cap * 0.6
    draw.rectangle([x1, y0, x1 + stroke, y0 + cap], fill=INK)
    for top in (y0, y0 + (cap - stroke) / 2, y0 + cap - stroke):
        draw.rectangle([x1, top, x1 + ew, top + stroke], fill=INK)
    # V: two slanted strokes meeting at the bottom.
    x2 = x1 + ew + gap
    vw = cap * 0.78
    half = stroke * 0.6
    mid = x2 + vw / 2
    draw.polygon([(x2, y0), (x2 + stroke * 1.15, y0), (mid + half, y0 + cap), (mid - half, y0 + cap)], fill=INK)
    draw.polygon([(x2 + vw - stroke * 1.15, y0), (x2 + vw, y0), (mid + half, y0 + cap), (mid - half, y0 + cap)], fill=INK)


def label_width(cap: float) -> float:
    return cap * (0.72 + 0.22 + 0.6 + 0.22 + 0.78)


def with_label(im: Image.Image) -> Image.Image:
    """The "DEV" pill on the bottom edge of the tile (drawn at 4x, then scaled down)."""
    size = im.size[0]
    big = im.resize((size * 4, size * 4), Image.LANCZOS) if size < 1024 else im.copy()
    s = big.size[0]
    d = ImageDraw.Draw(big)
    cap = s * 0.105
    stroke = cap * 0.2
    pad_x, pad_y = cap * 0.55, cap * 0.38
    lw = label_width(cap)
    pw, ph = lw + pad_x * 2, cap + pad_y * 2
    cx, bottom = s / 2, s * 0.955
    box = [cx - pw / 2, bottom - ph, cx + pw / 2, bottom]
    rim = s * 0.018
    d.rounded_rectangle([box[0] - rim, box[1] - rim, box[2] + rim, box[3] + rim], radius=(ph + 2 * rim) / 2, fill=INK)
    d.rounded_rectangle(box, radius=ph / 2, fill=PILL)
    _letters(d, cx - lw / 2, box[1] + pad_y, cap, stroke)
    return big.resize((size, size), Image.LANCZOS) if big.size[0] != size else big


def render(im: Image.Image) -> Image.Image:
    """One production image of one size -> its Dev twin."""
    out = tint(im.convert("RGBA"))
    return with_label(out) if out.size[0] >= LABEL_MIN else out


def build() -> dict[str, bytes]:
    files: dict[str, bytes] = {}
    # Windows: every entry of the production .ico (hand-made small sizes included), full bleed.
    ico = Image.open(os.path.join(ICONS, "icon.ico"))
    ico_imgs = {n: render(ico.ico.getimage((n, n))) for n in ICO_SIZES}
    buf = io.BytesIO()
    ico_imgs[256].save(buf, format="ICO", sizes=[(n, n) for n in ICO_SIZES], append_images=[ico_imgs[n] for n in ICO_SIZES if n != 256])
    files["icon.ico"] = buf.getvalue()

    buf = io.BytesIO()
    render(Image.open(os.path.join(ICONS, "icon.png"))).save(buf, format="PNG", optimize=True)
    files["icon.png"] = buf.getvalue()

    # macOS: the 1024 px master of the production .icns (with its Big Sur margin), scaled down.
    base = tint(master())
    mac = {n: (with_label(base.resize((n, n), Image.LANCZOS)) if n >= LABEL_MIN else base.resize((n, n), Image.LANCZOS)) for n in ICNS_SIZES}
    buf = io.BytesIO()
    mac[1024].save(buf, format="ICNS", append_images=[mac[n] for n in ICNS_SIZES if n != 1024])
    files["icon.icns"] = buf.getvalue()
    return files


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="compare with the committed files instead of writing")
    args = ap.parse_args()
    files = build()
    if args.check:
        stale = []
        for name, data in files.items():
            path = os.path.join(OUT, name)
            if not os.path.exists(path) or open(path, "rb").read() != data:
                stale.append(name)
        if stale:
            print("stale Dev icons: " + ", ".join(stale) + " (run desktop/tools/icons/make_dev_icons.py)", file=sys.stderr)
            return 1
        print("Dev icons are current")
        return 0
    os.makedirs(OUT, exist_ok=True)
    for name, data in files.items():
        with open(os.path.join(OUT, name), "wb") as f:
            f.write(data)
        print(f"{name}: {len(data)} bytes sha256 {hashlib.sha256(data).hexdigest()[:16]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
