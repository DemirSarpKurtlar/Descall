"""MSIX visual assets (desktop/tools/msix/Assets) from the 1024 px app icon.

    python desktop/tools/msix/make_assets.py            # writes Assets/
    python desktop/tools/msix/make_assets.py --check    # fails when Assets/ is out of date

The PNGs are committed: build-msix.ps1 only copies them (no Pillow on the Windows runner).
Names follow the MRT scale / targetsize qualifiers; makepri (build-msix.ps1) indexes them.
"""
import io
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SRC = HERE.parents[2] / "Descall Icon.png"
OUT = HERE / "Assets"

# (base name, width, height, icon share of the shorter side)
TILES = [
    ("Square150x150Logo", 150, 150, 0.66),
    ("Square71x71Logo", 71, 71, 0.70),
    ("Square310x310Logo", 310, 310, 0.62),
    ("Wide310x150Logo", 310, 150, 0.66),
    ("StoreLogo", 50, 50, 1.0),
    ("Square44x44Logo", 44, 44, 1.0),
]
SCALES = [100, 200, 400]
TARGET_SIZES = [16, 24, 32, 48, 256]


def render(icon, w, h, share):
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    side = max(1, round(min(w, h) * share))
    im = icon.resize((side, side), Image.LANCZOS)
    canvas.paste(im, ((w - side) // 2, (h - side) // 2), im)
    return canvas


def png(img):
    b = io.BytesIO()
    img.save(b, "PNG", optimize=True)
    return b.getvalue()


def files():
    icon = Image.open(SRC).convert("RGBA")
    out = {}
    for name, w, h, share in TILES:
        out[f"{name}.png"] = png(render(icon, w, h, share))
        for s in SCALES:
            out[f"{name}.scale-{s}.png"] = png(render(icon, round(w * s / 100), round(h * s / 100), share))
    for t in TARGET_SIZES:
        img = png(render(icon, t, t, 1.0))
        out[f"Square44x44Logo.targetsize-{t}.png"] = img
        out[f"Square44x44Logo.targetsize-{t}_altform-unplated.png"] = img
        out[f"Square44x44Logo.targetsize-{t}_altform-lightunplated.png"] = img
    return out


def main():
    want = files()
    if "--check" in sys.argv:
        have = {p.name: p.read_bytes() for p in OUT.glob("*.png")} if OUT.exists() else {}
        if set(have) != set(want):
            sys.exit(f"Assets/ differs: run python {Path(__file__).name}")
        print(f"Assets/: {len(want)} files present")
        return
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.png"):
        old.unlink()
    for name, data in want.items():
        (OUT / name).write_bytes(data)
    print(f"wrote {len(want)} files to {OUT}")


if __name__ == "__main__":
    main()
