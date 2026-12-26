"""
What the windows look out on above the fifth floor: the front page's own forest, skyline and sky.

    python -P tools/render/outlook.py

Takes the two pictures the tower stands in front of (apps/web/public/assets/hero/sky-day and
sky-sunset, the same view at two hours), mixes them in linear light to an hour between the two and
wraps them round a full turn. Above the horizon they give way to the photographed sky the rooms are
lit by (sky.py: cache/out/outside); below, the near treetops are painted in from pieces of the
picture's own, so nothing repeats. Writes apps/web/public/walk/outside/sky-mid.jpg (floors 6 to 19)
and sky-high.jpg (floor 20 up): the higher you stand, the further down the land falls away.
"""

import json
import os

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "..", "apps", "web", "public")
HERO = os.path.join(WEB, "assets", "hero")
W, H = 4096, 2048
SUNSET = 0.42  # how far from day to sunset
SUN_AT = 0.242  # where the rooms' sun stands, as a fraction of the turn (sky.py)
# Metres above the ground, tamed: a flat picture can only be opened out so far.
FLOORS = {"sky-mid": 1.35, "sky-high": 1.9}

cam = json.load(open(os.path.join(HERO, "towers.json")))["camera"]


def linear(name):
    im = Image.open(os.path.join(HERO, name)).convert("RGB")
    return (np.asarray(im, np.float32) / 255) ** 2.2


day, dusk = linear("sky-day.webp"), linear("sky-sunset.webp")
PH, PW = day.shape[:2]
k = PH / cam["frame"]
focal, horizon, mid = cam["focal"] * k, cam["horizon"] * k, PW / 2
edge = np.degrees(np.arctan(PW / 2 / focal)) - 0.5
sun = np.degrees(np.arctan((0.727 - 0.5) * PW / focal))  # the sunset's sun, in the picture

# Round the turn: the picture, its mirror image, then most of it again and that part's mirror
# image, so every join meets itself. Only the first shows the sun; the others stay nearer day.
part = 360 / 2 - 2 * edge  # what is left for the second pair
az = (np.arange(W) + 0.5) / W * 360
start = SUN_AT * 360 - (sun + edge)
t = (az - start) % 360
a, b = 2 * edge, 180 - 2 * edge
src = np.select([t < a, t < 2 * a, t < 2 * a + b], [t - edge, edge - (t - a), -edge + (t - 2 * a)], -edge + (360 - t))
near = np.abs((t - (edge + sun) + 180) % 360 - 180)
mix = SUNSET * (0.55 + 0.45 * np.clip(1 - (near - 40) / 50, 0, 1))
x = mid + np.tan(np.radians(src)) * focal

el = 90 - (np.arange(H) + 0.5) / H * 180


def sample(img, xs, ys):
    x0, y0 = np.clip(np.floor(xs).astype(int), 0, PW - 2), np.clip(np.floor(ys).astype(int), 0, PH - 2)
    fx, fy = np.clip(xs - x0, 0, 1)[None, :, None], np.clip(ys - y0, 0, 1)[:, None, None]
    top = img[y0][:, x0] * (1 - fx) + img[y0][:, x0 + 1] * fx
    low = img[y0 + 1][:, x0] * (1 - fx) + img[y0 + 1][:, x0 + 1] * fx
    return top * (1 - fy) + low * fy


def dabs(out, m, high, rng):
    """Treetops over treetops, far to near, each a soft-edged piece of the picture's canopy at random."""
    row = lambda e: (90 - e) / 180 * H  # noqa: E731
    deg = W / 360
    top = -np.degrees(np.arctan((1905 / 2244 * PH - horizon) / focal * high))
    # Trees also stand before each join, where the promenade would meet its own reflection.
    todo = [(j + rng.uniform(-7, 7), rng.uniform(top, top + 2.2 * high), 0.8) for j in joins for _ in range(16)]
    e = top + 1.0
    while e > -90:
        size = 0.75 + (top - e) / 30
        n = int(360 * np.cos(np.radians(e)) / (5.5 * size)) + 6
        todo += [((i + rng.uniform(-0.5, 0.5)) * 360 / n, e + rng.uniform(-1.2, 1.2) * size, size) for i in range(n)]
        e -= 2.6 * size
    for a0, e0, size in sorted(todo, key=lambda d: -d[1]):
        ph, pw = 150, rng.integers(230, 330)
        y0, x0 = rng.integers(int(PH * 0.885), PH - ph - 6), rng.integers(0, PW - pw)
        bit = day[y0 : y0 + ph, x0 : x0 + pw] * (1 - m) + dusk[y0 : y0 + ph, x0 : x0 + pw] * m
        if rng.random() < 0.5:
            bit = bit[:, ::-1]
        # As big across as down, on a picture that widens towards its foot.
        w, h = int(pw * 0.42 * size / max(np.cos(np.radians(e0)), 0.2)), int(ph * 0.42 * size * high**0.5)
        bit = np.stack([np.asarray(Image.fromarray(bit[..., c]).resize((w, h), Image.BICUBIC)) for c in range(3)], -1)
        v, u = np.mgrid[-1 : 1 : h * 1j, -1 : 1 : w * 1j]
        ragged = np.asarray(Image.fromarray(rng.random((7, 9)).astype(np.float32)).resize((w, h), Image.BICUBIC))
        k = np.clip((1.05 - np.hypot(u, v) + 0.35 * (ragged - 0.5)) / 0.4, 0, 1)[..., None]
        k = k * k * (3 - 2 * k)
        # The crown is lit, the skirts fall into shade.
        bit = np.maximum(bit, 0) * (1.12 - 0.35 * (v[..., None] + 1) / 2) * rng.uniform(0.85, 1.15)
        r0, c0 = int(row(e0)) - h // 2, int(a0 * deg) - w // 2
        r = np.arange(max(r0, 0), min(r0 + h, H))
        c = np.arange(c0, c0 + w) % W
        kk = k[r - r0]
        out[np.ix_(r, c)] = out[np.ix_(r, c)] * (1 - kk) + bit[r - r0] * kk
    return out


joins = [(start + q) % 360 for q in (0, a, 2 * a, 2 * a + b)]
for name, high in FLOORS.items():
    rng = np.random.default_rng(7)
    up = np.where(el > 18, 18 + 15.5 * (1 - np.exp(-(el - 18) / 24)), el)
    down = np.tan(np.radians(np.maximum(-el, 0))) / high * focal
    # Past the picture's foot the treetops go on, turned over, and larger the further down you look.
    foot = PH - 8 - horizon
    band = foot * 0.42
    past = np.maximum(down - foot, 0)
    fold = np.abs((past * 0.5 + band) % (2 * band) - band)
    down = np.where(down > foot, foot - band + fold, down)
    y = np.where(el >= 0, horizon - np.tan(np.radians(up)) * focal, horizon + down)
    m = mix[None, :, None]
    out = sample(day, x, y) * (1 - m) + sample(dusk, x, y) * m
    out = dabs(out, float(mix.mean()), high, rng)
    above = Image.open(os.path.join(HERE, "cache", "out", "outside", "sky-high.png")).convert("RGB").resize((W, H), Image.BICUBIC)
    above = (np.asarray(above, np.float32) / 255) ** 2.2 * 0.88
    k = np.clip((el - 3.0) / 9.0, 0, 1)
    k = (k * k * (3 - 2 * k))[:, None, None]
    out = out * (1 - k) + above * k
    # Seen from a lit room: brighter than the room, a little haze lying along the horizon.
    out = out * 1.5
    haze = (0.30 * np.exp(-np.abs(el + 1.0) / 5.0))[:, None, None]
    out = out * (1 - haze) + np.array([0.80, 0.77, 0.74], np.float32) * haze
    out = out / (1 + 0.22 * out)
    im = Image.fromarray(np.clip(out ** (1 / 2.2) * 255 + 0.5, 0, 255).astype(np.uint8))
    im = im.filter(ImageFilter.GaussianBlur(0.8))  # the lens is focused on the room
    path = os.path.join(WEB, "walk", "outside", name + ".jpg")
    im.save(path, "JPEG", quality=78, optimize=True, progressive=True)
    print(name, os.path.getsize(path) // 1024, "KB")
