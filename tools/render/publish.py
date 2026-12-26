"""
Turns the finished renders into the walk-through's images.

    python -P tools/render/publish.py [folder] [--all]

Reads tools/render/cache/out/ (or the folder given: drafts, say), grades each picture (darkroom.py)
and writes to apps/web/public/walk/, the names the viewer asks
for (walk.ts: roomShots, outsideView):

    <type>/<slug>.png      -> <type>/<slug>.webp       the room, clear glass left transparent
    <type>/<slug>.all.png  -> <type>/<slug>.all.webp   its small all-round companion
    outside/garden.png     -> outside/garden.jpg       what the lower windows look out on (the higher: outlook.py)

Pictures published since they were rendered are left alone, so it can run again as rooms finish;
--all does every one.
"""

import os
import sys
import time

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from darkroom import grade  # noqa: E402

args = [a for a in sys.argv[1:] if not a.startswith("--")]
SRC = args[0] if args else os.path.join(HERE, "cache", "out")
SPAN = 340  # degrees across a room's picture (walk.ts)
DST = os.path.join(HERE, "..", "..", "apps", "web", "public", "walk")



KERNEL = np.exp(-(np.arange(-8, 9, dtype=np.float32) ** 2) / 18)
KERNEL /= KERNEL.sum()


def clean(im):
    """
    Settles the speckle in half-clear glass. The renderer smooths the light on the glass but not
    its transparency, and a PNG keeps the one divided by the other: so put them back together,
    calm the transparency, and divide again.
    """
    px = np.asarray(im, np.float32) / 255
    a = im.getchannel("A")
    # Only where the glass is, inside its edges: solid things and outlines stay crisp.
    glass = a.filter(ImageFilter.MedianFilter(5)).point(lambda v: 255 if v < 215 else 0).filter(ImageFilter.MinFilter(3))
    mask = np.asarray(glass, np.float32) / 255
    if not mask.any():
        return im

    def blur(v, r=8):
        for _ in range(2):
            wide = np.pad(v, ((r, r), (0, 0)), "edge")
            v = sum(KERNEL[i] * wide[i : i + v.shape[0]] for i in range(2 * r + 1)).T
        return v

    alpha = px[..., 3]
    calm = blur(alpha * mask) / np.maximum(blur(mask), 1e-3)
    calm = np.where(mask > 0, calm, alpha)
    light = px[..., :3] * alpha[..., None]
    rgb = np.where(mask[..., None] > 0, light / np.maximum(calm, 0.02)[..., None], px[..., :3])
    return Image.fromarray(np.clip(np.dstack([rgb, calm]) * 255 + 0.5, 0, 255).astype(np.uint8), "RGBA")


def fresh(src, out):
    """Published already, from this very render (or the render is still being written)."""
    made = os.path.getmtime(src)
    if time.time() - made < 15:
        return True
    return "--all" not in sys.argv and os.path.exists(out) and os.path.getmtime(out) >= made


total = 0
for kind in sorted(os.listdir(SRC)):
    src = os.path.join(SRC, kind)
    if not os.path.isdir(src):
        continue
    dst = os.path.join(DST, kind)
    os.makedirs(dst, exist_ok=True)
    for name in sorted(os.listdir(src)):
        if not name.endswith(".png") or name.startswith("_"):
            continue
        stem = name[:-4]
        if kind == "outside" and stem != "garden":
            continue  # the skies become the higher floors' views in outlook.py
        out = os.path.join(dst, stem + (".jpg" if kind == "outside" else ".webp"))
        if fresh(os.path.join(src, name), out):
            continue
        with Image.open(os.path.join(src, name)) as im:
            if kind == "outside":
                grade(im.convert("RGB"), im.width / 360, wrap=True).save(out, "JPEG", quality=86, optimize=True, progressive=True)
            else:
                fill = stem.endswith(".all")
                grade(clean(im.convert("RGBA")), im.width / (360 if fill else SPAN), wrap=fill).save(out, "WEBP", quality=78 if fill else 84, alpha_quality=90, method=6)
                old = os.path.join(dst, stem + ".jpg")
                if os.path.exists(old):
                    os.remove(old)
            size = os.path.getsize(out)
            total += size
            print(f"{kind}/{stem:<20} {im.width}x{im.height}  {size / 1024:.0f} KB")
print(f"{total / 1024 / 1024:.1f} MB in all")
