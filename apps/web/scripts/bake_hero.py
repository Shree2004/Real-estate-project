"""
Bakes the scenery of the hero render into layers for the tower screen. The towers themselves are
built and rendered in 3D (tools/render/tower.py); here they are only painted out.

Source: apps/web/.asset-src/hero/premium.webp, 1122 x 1402.
Output: apps/web/public/assets/hero/, each at day, sunset (the render as shot) and night
  sky-<time>.webp      sky, hills, distant city and a belt of trees; towers painted out; widened sideways
  fg-<time>.webp       trees, palms, clubhouse and road (RGBA) as in the render, widened sideways
                       with trees only, so the view can pan across it
  *-p.webp             the same for phones held upright (phone_hero.py)
  manifest.json        layer placement in frame units (1 = frame width; the frame is square)

Coordinates below are source pixels. The top CROP rows of plain sky are dropped so the frame is
square; frame px = source px with y - CROP. Run:  python apps/web/scripts/bake_hero.py

Sharpness: masks and colours are worked out on the render as shot. premium@2x.webp is the same
render upscaled 4x with Real-ESRGAN (realesrgan-x4plus) and brought down to 2x with Lanczos; where
a layer shows the render's own pixels, its fine detail comes from that file instead of a plain
Lanczos enlargement. Without the file the bake falls back to Lanczos + unsharp mask.
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

import phone_hero

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '.asset-src', 'hero', 'premium.webp')
SRC_HI = os.path.join(ROOT, '.asset-src', 'hero', 'premium@2x.webp')  # AI upscale, K times SRC
OUT = os.path.join(ROOT, 'public', 'assets', 'hero')
# The skies are photographs (tools/render/fetch_assets.py): by day the one that lights the towers,
# at sunset one graded to the render's own colours. With each, which way the frame looks into it
# (0-1 round the panorama); the sunset's puts its sun where the render has it.
SKY_DIR = os.path.join(ROOT, '..', '..', 'tools', 'render', 'cache', 'ph', 'hdri')
SKY = {'day': ('kloofendal_48d_partly_cloudy_puresky.jpg', 0.352), 'sunset': ('kloppenheim_06_puresky.jpg', 0.5235)}
# The render's sunset, top of the frame down to the hills.
DUSK = [(0, (55, 98, 158)), (0.15, (76, 117, 175)), (0.31, (105, 137, 190)), (0.46, (129, 153, 198)), (0.62, (160, 170, 201)), (0.77, (182, 172, 184)), (0.92, (214, 180, 158)), (1, (224, 182, 150))]
FOCAL, CENTRE, HORIZON = 1150, 561, 1090  # the render's camera, source px (as in tower.py)

ONLY = sys.argv[1:]  # layers to write (sky-sunset fg-night ...); all of them if none are named
CROP = 280  # rows of sky dropped from the top
N = 1122  # frame size, source px
K = 2  # bake scale: layers are stored at N * K px per frame
MARGIN = 0.75  # sideways extension each side, frame widths

# Each tower: side edges (fractional px), a rough roof line to start the sky key from, the row
# where trees and the clubhouse start in front of it.
TOWERS = {
    'tower-a': {
        'x0': 249.5,
        'x1': 546.5,
        'roof': [(249, 482), (272, 474), (286, 452), (350, 452), (351, 432), (381, 414), (505, 440), (506, 522), (547, 529)],
        'base': 1194,
    },
    'tower-b': {
        'x0': 606.5,
        'x1': 845.0,
        'roof': [(606, 706), (631, 688), (660, 666), (691, 652), (711, 640), (810, 656), (811, 712), (845, 716)],
        'base': 1190,
    },
}
# Hills, distant city and near trees: below this row the side fills copy landscape, not sky.
RIDGE_LEFT = 1010
RIDGE_RIGHT = 1036  # the sun sits just above the hills on the right
SUN_TOP = 985  # rows from here to the ridge hold the sun's disc and its glare
TREE_TOP = 1035  # nothing nearer than the city starts above this row
SOLID = 1135  # from here down everything outside the towers is foreground
MID_SOLID = 1112  # between the towers: lit palms and the clubhouse deck
LAMPS = [(949, 1169), (1041, 1168)]


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def lum(a):
    return 0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2]


def push_pull(rgb, wt):
    """Fill pixels with weight < 1 from coarser levels (smooth hole filling)."""
    h, w = wt.shape
    if h <= 1 and w <= 1:
        return rgb
    c = rgb * wt[..., None]
    nh, nw = (h + 1) // 2, (w + 1) // 2
    pad_c = np.zeros((nh * 2, nw * 2, 3))
    pad_a = np.zeros((nh * 2, nw * 2))
    cnt = np.zeros((nh * 2, nw * 2))
    pad_c[:h, :w] = c
    pad_a[:h, :w] = wt
    cnt[:h, :w] = 1
    sc = pad_c.reshape(nh, 2, nw, 2, 3).sum((1, 3))
    sa = pad_a.reshape(nh, 2, nw, 2).sum((1, 3))
    sn = cnt.reshape(nh, 2, nw, 2).sum((1, 3))
    a_low = sa / sn
    rgb_low = np.where(sa[..., None] > 0, sc / np.maximum(sa, 1e-6)[..., None], 0)
    rgb_low = push_pull(rgb_low, np.minimum(1, a_low))
    up = np.repeat(np.repeat(rgb_low, 2, 0), 2, 1)[:h, :w]
    up = np.asarray(Image.fromarray(np.clip(up, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(1)), dtype=float)
    a = np.clip(wt * 1.5, 0, 1)[..., None]
    return a * rgb + (1 - a) * up


def morph(m, r, grow):
    img = Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8))
    img = img.filter(ImageFilter.MaxFilter(2 * r + 1) if grow else ImageFilter.MinFilter(2 * r + 1))
    return np.asarray(img, dtype=float) / 255


def blur(a, r):
    if a.ndim == 2:
        img = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
        return np.asarray(img.filter(ImageFilter.GaussianBlur(r)), dtype=float) / 255
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r)), dtype=float)


def interp(pts, x):
    xs, ys = zip(*pts)
    return np.interp(x, xs, ys)


def mirror_index(t, period):
    """Index into a strip of `period` px, mirrored at both ends, for any offset t >= 0."""
    t = np.mod(t, 2 * period)
    return np.where(t < period, t, 2 * period - 1 - t)


def up_rgb(rgb):
    """A source-px image at bake scale, as the bake has always enlarged it."""
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    im = im.resize((rgb.shape[1] * K, rgb.shape[0] * K), Image.LANCZOS)
    return np.asarray(im.filter(ImageFilter.UnsharpMask(radius=1.4, percent=45, threshold=2)), dtype=np.float32)


def up_mask(m):
    im = Image.fromarray(np.asarray(m, dtype=np.float32))  # mode F
    return np.asarray(im.resize((m.shape[1] * K, m.shape[0] * K), Image.BILINEAR), dtype=np.float32)


def with_detail(rgb, base, base_hi, wt, cols=None):
    """
    `rgb` at bake scale, plus the fine detail of the AI upscale where weight `wt` says the layer
    shows `base` (the render's own pixels): base_hi minus base as plainly enlarged. `cols`: the
    columns of rgb that base covers (a widened layer keeps its margins as they were).
    """
    out = up_rgb(rgb)
    if base_hi is None:
        return out
    a, b = (0, rgb.shape[1]) if cols is None else cols
    det = (base_hi - up_rgb(base)) * up_mask(wt)[..., None]
    out[:, a * K : b * K] += det
    return out


def save_rgba(name, rgb, alpha, scale=K, q=88, hi=None):
    """hi: the layer already at bake scale (sharpened from the AI upscale); else rgb is enlarged."""
    if ONLY and name.split('.')[0] not in ONLY:
        return
    size = (rgb.shape[1] * scale, rgb.shape[0] * scale)
    if hi is not None:
        assert hi.shape[:2] == (size[1], size[0]), (hi.shape, size)
        im = Image.fromarray(np.clip(hi, 0, 255).astype(np.uint8))
    else:
        im = Image.fromarray(up_rgb(rgb).clip(0, 255).astype(np.uint8))
    if alpha is None:
        out = im.convert('RGB')
    else:
        a = Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8)).resize(size, Image.LANCZOS)
        out = im.convert('RGBA')
        out.putalpha(a)
    path = os.path.join(OUT, name)
    out.save(path, 'WEBP', quality=q, method=6)
    print(f'{name:22s} {out.size[0]}x{out.size[1]}  {os.path.getsize(path) >> 10} KB')


def widen(rgb, sky_rows_left, sky_rows_right, alpha=None):
    """
    Extend sideways by MARGIN, mirrored, softening with distance from the edge. Near the horizon
    on the right, where the sun sits, the sky is instead a stretched edge strip (no second sun).
    """
    h, w = rgb.shape[:2]
    m = round(w * MARGIN)
    ys = np.arange(h)[:, None]

    def side(right):
        d = np.arange(m)[None, :]  # distance out from the edge
        src = (w - 1 - mirror_index(d, w)) if right else mirror_index(d, w)
        mirrored = rgb[:, src[0]]
        mirrored_a = alpha[:, src[0]] if alpha is not None else None
        # Sky: a narrow edge strip stretched across the margin, blurring with distance.
        strip = 0.06 if right else 0.2
        sw = max(2, round(w * strip))
        sidx = np.clip((d * sw / m).astype(int), 0, sw - 1)
        sidx = (w - 1 - sidx) if right else sidx
        stretched = rgb[:, sidx[0]]

        def soften(img, radii):
            levels = [img] + [blur(img, r) for r in radii]
            f = np.clip(d / m, 0, 0.999) * (len(levels) - 1)
            i0 = np.floor(f).astype(int)
            t = (f - i0)[..., None]
            out = np.zeros_like(img)
            for k in range(len(levels) - 1):
                sel = (i0 == k)[..., None]
                out = np.where(sel, levels[k] * (1 - t) + levels[k + 1] * t, out)
            return out

        ridge = sky_rows_right if right else sky_rows_left
        if ridge is None:
            sky = stretched
        else:
            # Clouds: the sky mirrored outwards, softening. In the sun's band the edge strip instead,
            # so there is no second sun.
            sun = smooth(SUN_TOP - CROP - 25, SUN_TOP - CROP, ys) if right else np.zeros((h, 1))
            sky = soften(mirrored, (2, 5, 9)) * (1 - sun[..., None]) + soften(stretched, (6, 14, 24)) * sun[..., None]
        if ridge is None:
            mix = np.ones((h, 1))
        else:
            mix = smooth(ridge - 10, ridge + 6, ys)  # 0 = sky, 1 = landscape
        out = sky * (1 - mix[..., None]) + mirrored * mix[..., None] if ridge is not None else mirrored
        out_a = mirrored_a
        if right:
            return out, out_a
        return out[:, ::-1], (out_a[:, ::-1] if out_a is not None else None)

    left, left_a = side(False)
    right, right_a = side(True)
    wide = np.concatenate([left, rgb, right], 1)
    wide_a = np.concatenate([left_a, alpha, right_a], 1) if alpha is not None else None
    return wide, wide_a


def day_grade(img, lit, tree):
    """
    Late morning (about noon) from the sunset render: the warm low light turned neutral and
    brighter, the windows that glow at sunset turned back into glass, the trees greener.
    """
    L = lum(img)[..., None]
    t = smooth(40, 210, L)  # highlights take the most correction (they carry the sunset light)
    gains = np.array([1.02, 1.0, 0.97]) * (1 - t) + np.array([0.86, 0.97, 1.16]) * t
    out = img * gains
    out = out * 0.85 + lum(out)[..., None] * 0.15  # less of the evening saturation
    # Brighter midday exposure, lifted shadows.
    out = 255 * (1 - (1 - np.clip(out, 0, 255) / 255) ** 1.35)
    # Lit windows become glass reflecting the sky.
    glass = np.array([22, 34, 48]) + lum(img)[..., None] / 255 * np.array([120, 150, 178])
    w = np.clip(lit * 0.95, 0, 1)[..., None]
    out = out * (1 - w) + glass * w
    # Foliage: greener, a little less yellow.
    tr = tree[..., None]
    g = out.copy()
    g[..., 0] *= 0.9
    g[..., 1] *= 1.06
    g[..., 2] *= 0.92
    out = out * (1 - tr) + g * tr
    return np.clip(out, 0, 255)


def day_sky(sky, ridge_rows):
    """Clear midday sky with the render's clouds, white, over the day-graded landscape."""
    h, w = sky.shape[:2]
    ys = np.arange(h)[:, None]
    L = lum(sky)
    detail = L - blur(L / 255, 22) * 255  # 2D blur works on 0..1
    dens = smooth(1.5, 14, np.abs(detail)) * 0.75 + smooth(2, 18, detail) * 0.45
    dens = np.clip(blur(np.clip(dens, 0, 1), 1.5), 0, 1)
    ridge = interp([(0, ridge_rows[0]), (w - 1, ridge_rows[1])], np.arange(w))[None, :]
    v = np.clip(ys / np.maximum(ridge, 1), 0, 1)[..., None]
    top = np.array([56, 116, 200])
    horizon = np.array([176, 206, 234])
    base = top * (1 - v ** 1.6) + horizon * v ** 1.6
    cloud = np.array([246, 248, 252]) - (1 - dens[..., None]) * 0
    shade = (1 - smooth(-30, 30, detail))[..., None] * 34  # cloud undersides a little grey
    clouds = base * (1 - dens[..., None] * 0.9) + (cloud - shade) * dens[..., None] * 0.9
    land = smooth(ridge - 8, ridge + 4, ys)[..., None]
    # Distance haze over the hills and city.
    hazed = sky * 0.72 + np.array([200, 216, 232]) * 0.28
    return clouds * (1 - land) + hazed * land, land[..., 0] * 0.72  # how much of the render shows


def photo_sky(w, h, time):
    """A photographed sky as the render's camera would see it, w x h at bake scale (widened)."""
    Image.MAX_IMAGE_PIXELS = None
    file, centre = SKY[time]
    pano = np.asarray(Image.open(os.path.join(SKY_DIR, file)).convert('RGB'), dtype=np.float32)
    H, W = pano.shape[:2]
    x = ((np.arange(w, dtype=np.float32) + 0.5) / K - N * MARGIN - CENTRE) / FOCAL
    y = (HORIZON - CROP - (np.arange(h, dtype=np.float32) + 0.5) / K) / FOCAL
    u = (centre + np.arctan(x) / (2 * np.pi)) % 1 * W - 0.5
    out = np.empty((h, w, 3), np.float32)
    x0 = np.floor(u).astype(int)
    fx = (u - x0)[:, None]
    for r in range(h):
        # Low down it is all haze: hold it a little above the panorama's own horizon.
        el = np.maximum(np.arctan(y[r] * np.cos(np.arctan(x))), np.radians(1.5))
        v = (0.5 - el / np.pi) * H - 0.5
        y0 = np.floor(v).astype(int)
        fy = (v - y0)[:, None]
        a = pano[y0, x0 % W] * (1 - fx) + pano[y0, (x0 + 1) % W] * fx
        b = pano[y0 + 1, x0 % W] * (1 - fx) + pano[y0 + 1, (x0 + 1) % W] * fx
        out[r] = a * (1 - fy) + b * fy
    if time == 'sunset':
        v = (np.arange(h) + 0.5) / K / (RIDGE_LEFT - CROP)
        want = np.stack([np.interp(v, [p for p, _ in DUSK], [c[k] for _, c in DUSK]) for k in range(3)], 1)
        have = out.mean(1)
        n = 80 * K
        pad = np.pad(have, ((n, n), (0, 0)), 'edge')
        have = np.stack([np.convolve(pad[:, k], np.ones(2 * n + 1) / (2 * n + 1), 'valid') for k in range(3)], 1)
        out *= ((want / have) ** 0.62)[:, None].astype(np.float32)
        L = lum(out)[..., None]
        return np.clip(L + (out - L) * 1.32, 0, 255)
    # Clouds stay white; the blue between them turns from violet to a clear midday blue.
    L = lum(out)[..., None]
    blue = np.clip((out[..., 2:3] - out[..., 0:1]) / 90, 0, 1)
    out = out * (1 - blue) + (out * np.array([0.80, 1.16, 1.20], np.float32) + 6) * blue
    out = 255 * (1 - (1 - np.clip(out, 0, 255) / 255) ** 1.22)
    # Haze towards the hills.
    hz = np.exp(-np.maximum(y, 0) / 0.085)[:, None, None]
    return out * (1 - 0.55 * hz) + np.array([206, 220, 236], np.float32) * 0.55 * hz


def tree_belt(sky, trees, alpha, top):
    """
    Trees standing behind the gardens, so that a gap in them, or the gardens fading as the view
    flies in, shows more trees. `trees` is the widened trees-only band, its first row at `top`.
    """
    up = 18 * K  # a little higher than the ones in front, so they fill the gaps between crowns
    y0 = top - up
    n = min(sky.shape[0] - y0, trees.shape[0])
    a = np.clip(alpha[:n], 0, 1)[..., None]
    sky[y0 : y0 + n] = sky[y0 : y0 + n] * (1 - a) + trees[:n] * 0.94 * a
    if y0 + n < sky.shape[0]:
        rest = sky.shape[0] - y0 - n
        sky[y0 + n :] = trees[n - 2 : n - 2 - rest : -1] * 0.94
    return sky


def night_sky(img, ridge_l, ridge_r, land):
    """After dark, from the sunset sky: its clouds in deep blue, the city's glow, a few stars."""
    h, w = img.shape[:2]
    ys = np.arange(h, dtype=np.float32)[:, None]
    ridge = np.interp(np.arange(w), [0, w - 1], [ridge_l, ridge_r])[None, :].astype(np.float32)
    v = np.clip(ys / ridge, 0, 1)[..., None]
    L = lum(img).astype(np.float32)
    small = Image.fromarray(np.clip(L, 0, 255).astype(np.uint8))
    broad = np.asarray(small.resize((w // 8, h // 8), Image.BILINEAR).filter(ImageFilter.GaussianBlur(22)).resize((w, h), Image.BILINEAR), dtype=np.float32)
    cloud = np.clip((L - broad) / 60, -0.5, 1)[..., None]
    top, mid, low = (np.array(c, np.float32) for c in ([7, 12, 34], [17, 27, 64], [58, 52, 84]))
    base = top * (1 - v) ** 1.3 + mid * (1 - (1 - v) ** 1.3)
    base = base * (1 - v ** 7) + low * v ** 7
    # The city below lights the undersides of the clouds and the air above the hills.
    x = (np.arange(w, dtype=np.float32)[None, :] / w - 0.5)[..., None]
    glow = np.exp(-((1 - v) / 0.12)) * np.exp(-(x / 0.42) ** 2) * np.array([74, 40, 24], np.float32)
    sky = base + glow + cloud * np.array([20, 24, 40], np.float32) * (0.5 + 0.8 * v)
    rnd = np.random.default_rng(4)
    n = 420
    sx = rnd.integers(4, w - 4, n)
    sy = (rnd.random(n) ** 1.4 * float(ridge.min()) * 0.78).astype(int) + 3
    for i, j, m in zip(sy, sx, rnd.random(n) ** 3 * 120 + 26):
        k = m * (1 - v[i, 0 if v.shape[1] == 1 else j, 0]) * max(0.0, 1 - 3 * float(cloud[i, j, 0]))
        sky[i, j] += k
        for di, dj in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            sky[i + di, j + dj] += k * 0.35
    # Hills and the distant city: dark, with its windows.
    lit = smooth(120, 200, lum(img)) * smooth(0.18, 0.4, (img[..., 0] - img[..., 2]) / np.maximum(img[..., 0], 1))
    ground = img * np.array([0.16, 0.18, 0.30], np.float32) + np.array([10, 11, 24], np.float32) + (lit[..., None] * img * np.array([0.62, 0.46, 0.3], np.float32))
    return np.clip(sky * (1 - land) + ground * land, 0, 255).astype(np.float32)


def night_ground(img, lamps, frame):
    """The gardens after dark: moonlit blue, the clubhouse and the street lamps with their own light."""
    warm = smooth(0.34, 0.56, (img[..., 0] - img[..., 2]) / np.maximum(img[..., 0], 1))
    lit = (warm * smooth(135, 215, lum(img)))[..., None].astype(np.float32)
    h, w = lit.shape[:2]
    halo = Image.fromarray(np.clip(lit[..., 0] * 255, 0, 255).astype(np.uint8)).resize((w // 4, h // 4), Image.BILINEAR)
    halo = np.asarray(halo.filter(ImageFilter.GaussianBlur(7)).resize((w, h), Image.BILINEAR), dtype=np.float32)[..., None] / 255
    out = img * np.array([0.15, 0.20, 0.30], np.float32) + np.array([2, 4, 11], np.float32)
    out = out * (1 - lit) + img * np.array([1.02, 0.86, 0.66], np.float32) * lit
    out = out + img * halo * np.array([0.42, 0.30, 0.16], np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    for x, y in lamps:
        r = np.hypot(xx - x, yy - y)[..., None] / frame
        out = out + np.array([255, 196, 120], np.float32) * (0.95 * np.exp(-(r / 0.0035) ** 2) + 0.42 * np.exp(-r / 0.008))
        out = out + img * np.array([1.0, 0.78, 0.5], np.float32) * 0.6 * np.exp(-(r / 0.03) ** 2)
    return np.clip(out, 0, 255).astype(np.float32)


def main():
    src = np.asarray(Image.open(SRC).convert('RGB'), dtype=float)
    assert src.shape[1] == N, src.shape
    H = src.shape[0]
    src_hi = None
    if os.path.exists(SRC_HI):
        src_hi = np.asarray(Image.open(SRC_HI).convert('RGB'), dtype=np.float32)
        assert src_hi.shape[:2] == (H * K, N * K), src_hi.shape
        print('detail from', os.path.basename(SRC_HI))
    L = lum(src)
    ys = np.arange(H)[:, None]
    xs = np.arange(N)[None, :]

    # ---------- tower masks ----------
    masks = {}
    for tid, t in TOWERS.items():
        m = np.zeros((H, N))
        x0, x1 = t['x0'], t['x1']
        cols = range(int(np.floor(x0)), int(np.ceil(x1)))
        # Sky colour beside the tower, per row.
        left_ref = src[:, int(x0) - 12 : int(x0) - 3].mean(1)
        right_ref = src[:, int(x1) + 4 : int(x1) + 13].mean(1)
        for x in cols:
            cov = min(1.0, x + 1 - x0, x1 - x)
            u = (x - x0) / (x1 - x0)
            ref = left_ref * (1 - u) + right_ref * u
            d = np.linalg.norm(src[:, x] - ref, axis=1)
            start = int(interp(t['roof'], x)) - 6
            top = start
            for y in range(start, start + 120):
                if d[y] > 38 and d[y + 1] > 38:
                    top = y
                    break
            m[top + 1 :, x] = cov
            m[top, x] = cov * np.clip(d[top] / 70, 0.35, 1)
        masks[tid] = m
    towers_any = np.maximum(masks['tower-a'], masks['tower-b'])
    print('tower masks')

    # ---------- foreground mask ----------
    r, g, b = src[..., 0], src[..., 1], src[..., 2]
    # Trees are green over red and blue; the distant city is beige or grey (red over green).
    tree = smooth(-14, 0, g - r) * smooth(4, 14, g - b) * smooth(190, 140, L)
    tree = np.maximum(tree, morph(morph((tree > 0.5).astype(float), 2, True), 2, False))
    tree *= (ys >= TREE_TOP)
    fg = np.where(ys >= SOLID, 1.0, tree)
    mid = (xs > TOWERS['tower-a']['x1']) & (xs < TOWERS['tower-b']['x0'])
    fg = np.where(mid & (ys >= MID_SOLID), 1.0, fg)
    # In front of a tower only below its base; the tower keeps its own facade above that.
    for t in TOWERS.values():
        inside = (xs >= t['x0'] - 1) & (xs <= t['x1'] + 1)
        fg = np.where(inside, smooth(t['base'] - 8, t['base'] + 2, ys), fg)
    # Soft edge where the solid foreground meets keyed trees.
    fg = np.clip(fg, 0, 1)
    fg[: TREE_TOP - 2] = 0
    print('foreground mask')

    # ---------- day ----------
    warm_all = smooth(0.3, 0.5, (src[..., 0] - src[..., 2]) / np.maximum(src[..., 0], 1))
    lit_all = warm_all * smooth(120, 200, L) * np.maximum(towers_any > 0.5, ys >= TREE_TOP)
    day = day_grade(src, lit_all, tree)
    day_hi = None
    if src_hi is not None:
        day_hi = day_grade(src_hi, up_mask(lit_all), up_mask(tree)).astype(np.float32)
    print('day grade')

    def hi_crop(img, y0, x0=0, x1=N):
        return None if img is None else img[y0 * K :, x0 * K : x1 * K]

    # ---------- foreground ----------
    # The render as it is, between sides widened from a trees-only copy (so the clubhouse and the
    # gaps at the tower bases are not mirrored out into the margins).
    fy = TREE_TOP - 4
    def fg_band(src_fg):
        fg_a = fg[fy:]
        rows = np.arange(fg_a.shape[0])[:, None] + fy

        # Trees only: over the towers and the clubhouse, rows down to the tower bases are replaced
        # by the trees beside them, mirrored (Tower A's side from the left, the rest from the right).
        ring_rgb = src_fg.copy()
        ring_a = fg_a.copy()
        lo = TOWERS['tower-a']['base'] + 12 - fy
        for s0, e0, side in [(int(TOWERS['tower-a']['x0']) - 2, int(TOWERS['tower-a']['x1']) + 2, 'left'),
                             (int(TOWERS['tower-a']['x1']) + 2, int(TOWERS['tower-b']['x1']) + 3, 'right')]:
            x = np.arange(s0, e0)
            src_x = (s0 - 1 - mirror_index(x - s0, s0)) if side == 'left' else (e0 + mirror_index(e0 - 1 - x, N - e0))
            src_x = src_x.astype(int)
            blend = smooth(lo - 10, lo, rows[:lo + 1] - fy)  # 0 = copied trees, 1 = the render below
            ring_rgb[: lo + 1, s0:e0] = src_fg[: lo + 1, src_x] * (1 - blend[..., None]) + src_fg[: lo + 1, s0:e0] * blend[..., None]
            ring_a[: lo + 1, s0:e0] = np.maximum(fg_a[: lo + 1, src_x] * (1 - blend) + fg_a[: lo + 1, s0:e0] * blend, 0)
        m = round(N * MARGIN)

        def solid(rgb0, alpha):
            filled = push_pull(rgb0, (alpha > 0.5).astype(float))
            return np.where(alpha[..., None] > 0.5, rgb0, filled)

        wide, wide_a = widen(solid(ring_rgb, ring_a), None, None, ring_a)
        belt, belt_a = wide.copy(), wide_a.copy()
        # The belt stands alone behind the gardens: from its crowns down it has no gaps. Foliage
        # from further along fills them.
        want = np.maximum(belt_a, smooth(1100, 1112, np.arange(belt_a.shape[0])[:, None] + fy))
        gaps = (belt_a < 0.6) & (want > 0)
        for d in (61, -61, 97, -97, 149, -149, 211, -211, 293, -293, 401, -401):
            ok = gaps & (np.roll(belt_a, d, 1) > 0.95)
            belt[ok] = np.roll(wide, d, 1)[ok]
            gaps &= ~ok
        belt_a = want
        wide[:, m : m + N] = solid(src_fg, fg_a)
        wide_a[:, m : m + N] = fg_a
        return wide, wide_a, belt, belt_a

    m_fg = round(N * MARGIN)
    fg_shown = (fg[fy:] > 0.5).astype(float)  # the band's middle shows the render where solid
    wide_d, wide_da, belt_d, belt_a = fg_band(day[fy:])
    save_rgba('fg-day.webp', wide_d, wide_da, q=82,
              hi=with_detail(wide_d, day[fy:], hi_crop(day_hi, fy), fg_shown, (m_fg, m_fg + N)))
    wide, wide_a, belt, _ = fg_band(src[fy:])
    belt_a = up_mask(belt_a)
    belt_d, belt = up_rgb(belt_d), up_rgb(belt)
    fg_hi = with_detail(wide, src[fy:], hi_crop(src_hi, fy), fg_shown, (m_fg, m_fg + N))
    save_rgba('fg-sunset.webp', wide, wide_a, q=82, hi=fg_hi)
    lamps = [(x + m_fg, y - fy) for x, y in LAMPS]
    save_rgba('fg-night.webp', wide, wide_a, q=82, hi=night_ground(fg_hi, [(x * K, y * K) for x, y in lamps], N * K))
    rect = {'x': -MARGIN, 'y': (fy - CROP) / N, 'w': 1 + 2 * MARGIN, 'h': (H - fy) / N}

    # ---------- sky ----------
    # Holes: the towers, and the solid foreground. Keyed trees in the city band stay in the sky
    # too, so nothing opens up there when the near trees slide past.
    solid_fg = (fg > 0.02) & (ys >= SOLID - 30)
    # (well clear of the towers: the render has a pale rim along their edges)
    hole = (morph(towers_any, 13, True) > 0.02) | (morph(solid_fg.astype(float), 2, True) > 0.02)
    def sky_band(src):
        sky = src.copy()
        # 1) Plain sky: per row, a straight blend across each hole between the colours either side.
        for y in range(CROP, H):
            row = hole[y]
            if not row.any():
                continue
            x = 0
            while x < N:
                if not row[x]:
                    x += 1
                    continue
                s = x
                while x < N and row[x]:
                    x += 1
                e = x  # hole is [s, e)
                lc = src[y, max(0, s - 5) : s].mean(0) if s > 0 else None
                rc = src[y, e : min(N, e + 5)].mean(0) if e < N else None
                lc = rc if lc is None else lc
                rc = lc if rc is None else rc
                if lc is None:
                    continue
                u = (np.arange(s, e) - s + 0.5) / (e - s)
                sky[y, s:e] = lc[None] * (1 - u[:, None]) + rc[None] * u[:, None]
        sky = np.where(hole[..., None], blur(sky, 3), sky)
        # 2) Hills and city behind the towers: the landscape beside each tower, mirrored into the gap
        #    (Tower A from its left, Tower B from its right, which keeps the sun out of the copy).
        in_towers = morph(towers_any, 13, True) > 0.02
        edge = blur(in_towers.astype(float), 5)[..., None]
        for tid, (side, start) in {'tower-a': ('left', 1024), 'tower-b': ('right', 1037)}.items():
            t = TOWERS[tid]
            s0, e0 = int(t['x0']) - 14, int(t['x1']) + 15
            x = np.arange(s0, e0)
            if side == 'left':
                src_x = s0 - 1 - mirror_index(x - s0, s0)
            else:
                src_x = e0 + mirror_index(e0 - 1 - x, N - e0)
            land = src[:, src_x.astype(int)]
            v = smooth(start - 8, start + 6, ys)[..., None]
            w = v * np.clip((edge[:, s0:e0] - 0.2) / 0.25, 0, 1)
            sky[:, s0:e0] = np.where(in_towers[:, s0:e0, None], sky[:, s0:e0] * (1 - w) + land * w, sky[:, s0:e0])
        # The copies take the colour of the render's own strip between the towers where they meet it,
        # less and less towards their far side, so the haze over the hills runs through.
        between = (int(TOWERS['tower-a']['x1']) + 15, int(TOWERS['tower-b']['x0']) - 14)
        band = smooth(985, 1005, ys) * (1 - smooth(1100, 1125, ys))
        for s0, e0, inner in ((int(TOWERS['tower-a']['x0']) - 14, between[0], between[0]), (between[1], int(TOWERS['tower-b']['x1']) + 15, between[1])):
            left = inner == between[0]
            here = np.median(sky[:, inner - 30 : inner - 4] if left else sky[:, inner + 4 : inner + 30], 1)
            there = np.median(sky[:, inner + 2 : inner + 16] if left else sky[:, inner - 16 : inner - 2], 1)
            gap = there - here
            k = np.exp(-0.5 * (np.arange(-24, 25) / 8) ** 2)
            gap = np.stack([np.convolve(np.pad(gap[:, c], 24, 'edge'), k / k.sum(), 'valid') for c in range(3)], 1)
            near = (np.arange(s0, e0) - s0) / (e0 - s0) if left else (e0 - np.arange(s0, e0)) / (e0 - s0)
            sky[:, s0:e0] = np.clip(sky[:, s0:e0] + gap[:, None] * (near[None, :] * band)[..., None], 0, 255)
        soft = blur(sky, 4)
        for x in between:
            w = np.exp(-0.5 * ((xs - x) / 4) ** 2) * (ys < 1060)
            sky = sky * (1 - w[..., None]) + soft * w[..., None]
        # 3) Below the tree line: pull colour down from above (hidden behind the trees anyway).
        under = (ys >= SOLID - 20) & hole
        # Dark canopy colour, so a glimpse under the trees (parallax) reads as more trees.
        canopy = src[SOLID : SOLID + 120][fg[SOLID : SOLID + 120] > 0.9].mean(0) * 0.8
        sky = np.where(under[..., None], canopy[None, None, :], sky)
        sky = np.where((ys >= SOLID - 40)[..., None] & hole[..., None], blur(sky, 6), sky)
        sky = sky[CROP:]
        return sky

    # Detail only where the sky layer still shows the render (not inside the painted-out holes).
    open_sky = 1 - morph(hole.astype(float), 2, True)[CROP:]
    m_sky = round(N * MARGIN)
    at = (fy - CROP) * K
    ridges = (RIDGE_LEFT - CROP, RIDGE_RIGHT - CROP)
    sky_d, land_d = day_sky(sky_band(day), ridges)
    wide_d, _ = widen(sky_d, *ridges)
    day_hi_sky = with_detail(wide_d, day[CROP:], hi_crop(day_hi, CROP), open_sky * land_d, (m_sky, m_sky + N))
    # Above the hills, the photographed skies.
    h, w = day_hi_sky.shape[:2]
    # The hills themselves start lower than the haze over them, on the left most of all.
    hills = np.interp((np.arange(w) + 0.5) / K - m_sky, [0, 560, 850, N - 1], [1043 - CROP, 1043 - CROP, 1036 - CROP, 1034 - CROP])[None, :]
    land = smooth(hills - 16, hills + 4, ((np.arange(h) + 0.5) / K)[:, None])[..., None].astype(np.float32)
    day_hi_sky = photo_sky(w, h, 'day') * (1 - land) + day_hi_sky * land
    # At noon the haze over the hills is blue-grey; the render's is lit by its setting sun.
    grey = lum(day_hi_sky)[..., None]
    green = np.clip((day_hi_sky[..., 1:2] - np.maximum(day_hi_sky[..., 0:1], day_hi_sky[..., 2:3])) / 10, 0, 1)
    cool = day_hi_sky * 0.12 + (grey * np.array([0.93, 1.005, 1.09], np.float32) + np.array([2, 4, 8], np.float32)) * 0.88
    day_hi_sky += (cool - day_hi_sky) * land * (1 - green)
    save_rgba('sky-day.webp', wide_d, None, q=86, hi=tree_belt(day_hi_sky, belt_d, belt_a, at))
    sky = sky_band(src)
    wide, _ = widen(sky, *ridges)
    sky_hi = with_detail(wide, src[CROP:], hi_crop(src_hi, CROP), open_sky, (m_sky, m_sky + N))
    sky_hi = photo_sky(w, h, 'sunset') * (1 - land) + sky_hi * land
    night = night_sky(sky_hi, ridges[0] * K, ridges[1] * K, land)
    save_rgba('sky-sunset.webp', wide, None, q=86, hi=tree_belt(sky_hi, belt, belt_a, at))
    save_rgba('sky-night.webp', wide, None, q=88, hi=tree_belt(night, night_ground(belt, [], N * K), belt_a, at))

    manifest = {
        'frame': N,
        'margin': MARGIN,
        # Files: <layer>-<day|sunset|night>.webp
        'sky': {'x': -MARGIN, 'y': 0, 'w': 1 + 2 * MARGIN, 'h': 1},
        'fg': rect,
    }
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=2)
    print('manifest.json')
    phone_hero.main()


if __name__ == '__main__':
    main()
