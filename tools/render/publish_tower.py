"""
Puts the tower renders (tower.py) where the page loads them:

    python tools/render/publish_tower.py

    apps/web/public/assets/hero/towers.json              the camera and the towers' solid shapes
    .../<tower>-<time>.webp, <tower>-<time>-s.webp       the building, full size and half size
    .../<tower>-roof-<time>.webp, <tower>-grove-...      its plants, cut out

The page projects the building back onto its shapes, and an edge that moves a little must still
find building there, not sky: so the building is opaque, its colours carried out past its outline.
"""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from darkroom import grade  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(HERE, "cache", "tower")
OUT = os.path.join(ROOT, "apps", "web", "public", "assets", "hero")
TIMES = ("day", "sunset", "night")
Image.MAX_IMAGE_PIXELS = None


def spread(rgb, w):
    """Colours carried into the places where w is 0, from coarser and coarser averages."""
    h, wd = w.shape
    if h <= 2 or wd <= 2:
        total = max(float(w.sum()), 1e-6)
        return np.where(w[..., None] > 0, rgb, (rgb * w[..., None]).sum((0, 1)) / total)
    ph, pw = h + h % 2, wd + wd % 2
    c = np.zeros((ph, pw, 3), np.float32)
    a = np.zeros((ph, pw), np.float32)
    c[:h, :wd] = rgb * w[..., None]
    a[:h, :wd] = w
    a2 = a.reshape(ph // 2, 2, pw // 2, 2).sum((1, 3))
    c2 = c.reshape(ph // 2, 2, pw // 2, 2, 3).sum((1, 3)) / np.maximum(a2, 1e-6)[..., None]
    low = spread(c2, np.minimum(a2, 1.0))
    up = low.repeat(2, 0).repeat(2, 1)[:h, :wd]
    k = np.clip(w, 0, 1)[..., None]
    return rgb * k + up * (1 - k)


def load(name):
    # Graded like the rooms, a little less: the towers stand in a photograph that is graded already.
    im = np.asarray(grade(Image.open(os.path.join(SRC, name)).convert("RGBA"), 16, 0.7), dtype=np.float32)
    return im[..., :3], im[..., 3] / 255


def save(im, name, **kw):
    path = os.path.join(OUT, name)
    im.save(path, "WEBP", method=6, **kw)
    print(f"{name:28s} {im.width}x{im.height}  {os.path.getsize(path) >> 10} KB", flush=True)


def building(tower, time):
    rgb, a = load(f"{tower}-{time}.png")
    full = Image.fromarray(np.clip(spread(rgb, (a > 0.6).astype(np.float32)), 0, 255).astype(np.uint8))
    save(full, f"{tower}-{time}.webp", quality=90)
    save(full.resize((full.width // 2, full.height // 2), Image.LANCZOS), f"{tower}-{time}-s.webp", quality=86)


def plants(tower, card, time):
    rgb, a = load(f"{tower}-{card}-{time}.png")
    out = np.dstack([spread(rgb, (a > 0.4).astype(np.float32)), a * 255])
    # exact: keep the colours under the transparent parts (they show at soft edges).
    save(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)), f"{tower}-{card}-{time}.webp", quality=82, exact=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    data = json.load(open(os.path.join(SRC, "towers.json")))
    only = sys.argv[1:]
    # Plants that the building hides altogether (or all but a few pixels of) need no picture.
    for tower, t in data["towers"].items():
        t["cards"] = {c: v for c, v in t["cards"].items() if load(f"{tower}-{c}-day.png")[1].sum() > 500}
    jobs = []
    for tower, t in data["towers"].items():
        for time in TIMES:
            if only and time not in only:
                continue
            jobs.append((building, tower, time))
            jobs += [(plants, tower, card, time) for card in t["cards"]]
    with ThreadPoolExecutor(6) as pool:
        for f in [pool.submit(j[0], *j[1:]) for j in jobs]:
            f.result()
    with open(os.path.join(OUT, "towers.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print("towers.json")


if __name__ == "__main__":
    main()
