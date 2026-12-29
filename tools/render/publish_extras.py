"""
Makes the page's files from the renders of handle.py and amenities.py.

    python -P tools/render/publish_extras.py

    assets/opening/rose.webp, lever.webp        the opening's door handle
    assets/amenities/<slug>.webp                the four amenity pictures
"""
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "cache", "out")
WEB = os.path.join(HERE, "..", "..", "apps", "web", "public", "assets")


def handle(name):
    im = Image.open(os.path.join(OUT, "handle", f"{name}.png")).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255
    h, w = a.shape[:2]
    # The shadow alone (dark and see-through) goes lighter, warmer, and out to nothing before the
    # edge of the picture. (Pixels of the metal itself are solid.)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    edge = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / (0.16 * h)
    fade = np.clip(edge, 0, 1) ** 1.5
    alpha = a[..., 3]
    soft = np.clip((0.97 - alpha) / 0.12, 0, 1)
    keep = 1 - soft * (1 - 0.72 * fade)
    a[..., 3] = np.where(alpha * keep < 0.004, 0, alpha * keep)
    warm = np.array([0.16, 0.13, 0.11], dtype=np.float32)
    a[..., :3] = a[..., :3] * (1 - soft[..., None]) + warm * soft[..., None]
    out = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").resize((1280, 640), Image.LANCZOS)
    save(out, "opening", name, 90)


def save(im, folder, name, quality):
    os.makedirs(os.path.join(WEB, folder), exist_ok=True)
    path = os.path.join(WEB, folder, f"{name}.webp")
    im.save(path, quality=quality, method=6)
    print(f"{folder}/{name}.webp {im.size[0]}x{im.size[1]} {os.path.getsize(path) >> 10} KB")


for n in ("rose", "lever"):
    if os.path.exists(os.path.join(OUT, "handle", f"{n}.png")):
        handle(n)
for n in ("clubhouse", "wellness", "outdoors", "everyday"):
    p = os.path.join(OUT, "amenities", f"{n}.png")
    if os.path.exists(p):
        save(Image.open(p).convert("RGB"), "amenities", n, 82)

# The rooms of the Residences panel: pictures taken in the walk-through (cache/checks/still-<type>-<room>.jpg,
# 1200 x 840: the page at /unit/<home>/walk/<room> with everything but the view hidden).
SHOTS = os.path.join(HERE, "cache", "checks")
for f in sorted(os.listdir(SHOTS)) if os.path.isdir(SHOTS) else []:
    if f.startswith("still-") and f.endswith(".jpg"):
        kind, room = f[6:-4].split("-", 1)
        save(Image.open(os.path.join(SHOTS, f)).convert("RGB").resize((1100, 770), Image.LANCZOS), f"rooms/{kind}", room, 78)
