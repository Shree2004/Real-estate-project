"""
Turns the finished renders into the walk-through's images.

    python -P tools/render/publish.py

Reads tools/render/cache/out/ and writes to apps/web/public/walk/, the names the viewer asks
for (walk.ts: roomShots, outsideView):

    <type>/<slug>.png      -> <type>/<slug>.webp       the room, clear glass left transparent
    <type>/<slug>.all.png  -> <type>/<slug>.all.webp   its small all-round companion
    outside/<name>.png     -> outside/<name>.jpg       what the windows look out on
"""

import os

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "cache", "out")
DST = os.path.join(HERE, "..", "..", "apps", "web", "public", "walk")



def clean(im):
    """Settles the speckle in half-clear glass: its transparency is not denoised by the renderer."""
    a = im.getchannel("A")
    calm = a.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
    # Only where the glass is, well inside its edges: solid things and outlines stay crisp.
    glass = a.point(lambda v: 255 if 8 < v < 250 else 0).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MinFilter(5))
    im.putalpha(Image.composite(calm, a, glass))
    return im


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
        with Image.open(os.path.join(src, name)) as im:
            if kind == "outside":
                out = os.path.join(dst, stem + ".jpg")
                im.convert("RGB").save(out, "JPEG", quality=86, optimize=True, progressive=True)
            else:
                out = os.path.join(dst, stem + ".webp")
                fill = stem.endswith(".all")
                clean(im.convert("RGBA")).save(out, "WEBP", quality=78 if fill else 84, alpha_quality=90, method=6)
                old = os.path.join(dst, stem + ".jpg")
                if os.path.exists(old):
                    os.remove(old)
            size = os.path.getsize(out)
            total += size
            print(f"{kind}/{stem:<20} {im.width}x{im.height}  {size / 1024:.0f} KB")
print(f"{total / 1024 / 1024:.1f} MB in all")
