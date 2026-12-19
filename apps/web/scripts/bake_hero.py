"""
Bakes the hero render into depth layers for the tower screen.

Source: apps/web/.asset-src/hero/premium.webp, 1122 x 1402.
Output: apps/web/public/assets/hero/
  sky.webp             sky, hills and distant city; towers and near trees painted out; widened sideways
  tower-a.webp         Tower A cut out (RGBA)
  tower-a-lights.webp  Tower A at night: the windows lit in the render, on black (blend with "screen")
  tower-b.webp, tower-b-lights.webp   the same for Tower B, moved so it is centred where Tower A is
  *-day.webp           sky, towers and foreground again at about noon (graded from the render)
  fg.webp              trees, palms, clubhouse and road (RGBA) as in the render, widened sideways
                       with trees only, so the view can pan across it
  fg-lights.webp       its own lights (clubhouse, lamps), on black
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

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '.asset-src', 'hero', 'premium.webp')
SRC_HI = os.path.join(ROOT, '.asset-src', 'hero', 'premium@2x.webp')  # AI upscale, K times SRC
OUT = os.path.join(ROOT, 'public', 'assets', 'hero')

CROP = 280  # rows of sky dropped from the top
N = 1122  # frame size, source px
K = 2  # bake scale: layers are stored at N * K px per frame
MARGIN = 0.75  # sideways extension each side, frame widths

# Each tower: side edges (fractional px), a rough roof line to start the sky key from, the row
# where trees and the clubhouse start in front of it, and how far it moves to stand where Tower A
# stands (every tower is drawn centred on the same spot; the page places them on the site).
TOWERS = {
    'tower-a': {
        'x0': 249.5,
        'x1': 546.5,
        'roof': [(249, 482), (272, 474), (286, 452), (350, 452), (351, 432), (381, 414), (505, 440), (506, 522), (547, 529)],
        'base': 1194,
        'shift': 0.0,
    },
    'tower-b': {
        'x0': 606.5,
        'x1': 845.0,
        'roof': [(606, 706), (631, 688), (660, 666), (691, 652), (711, 640), (810, 656), (811, 712), (845, 716)],
        'base': 1190,
        'shift': -328.0,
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
            # Clouds: the sky near the edge repeated outwards (shifted, not mirrored, so no symmetric
            # shapes), two copies half a period apart, each fading out where it wraps. It grows from
            # the edge colour. Near the sun's band the stretched strip, so the sun is not repeated.
            P = round(w * 0.24)
            ph = np.arange(m)
            def copy(shift):
                k = (ph + shift) % P
                x = (w - P + k) if right else (P - 1 - k)
                return rgb[:, x], np.minimum(k, P - 1 - k) / (P / 2)  # weight: 0 at the wrap
            c1, w1 = copy(0)
            c2, w2 = copy(P // 2)
            tile = (c1 * w1[None, :, None] + c2 * w2[None, :, None]) / (w1 + w2)[None, :, None]
            # Match the copy's tone to the edge it continues, fading the correction out with distance.
            edge_px = rgb[:, w - 24 :] if right else rgb[:, :24]
            corr = edge_px.mean(1) - tile[:, :24].mean(1)  # per row, h x 3
            kern = np.ones(15) / 15
            corr = np.stack([np.convolve(corr[:, c], kern, 'same') for c in range(3)], 1)[:, None, :]
            tile = tile + corr * np.exp(-d / (P * 0.6))[..., None]
            grow = smooth(0, P * 0.15, d)[..., None]
            clouds = stretched * (1 - grow) + tile * grow
            sun = smooth(SUN_TOP - CROP - 25, SUN_TOP - CROP, ys) if right else np.zeros((h, 1))
            sky = soften(clouds, (4, 10, 18)) * (1 - sun[..., None]) + soften(stretched, (6, 14, 24)) * sun[..., None]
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
    outlines = {}
    for tid, t in TOWERS.items():
        m = np.zeros((H, N))
        x0, x1 = t['x0'], t['x1']
        cols = range(int(np.floor(x0)), int(np.ceil(x1)))
        # Sky colour beside the tower, per row.
        left_ref = src[:, int(x0) - 12 : int(x0) - 3].mean(1)
        right_ref = src[:, int(x1) + 4 : int(x1) + 13].mean(1)
        tops = []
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
            tops.append((x, top))
        masks[tid] = m
        # Outline (frame px): roof samples every few px, down the sides to the frame bottom.
        roof = [tops[0]] + tops[2:-2:4] + [tops[-1]]
        pts = [(x0, H)] + [(x0, roof[0][1])] + [(x + 0.5, y) for x, y in roof[1:-1]] + [(x1, roof[-1][1]), (x1, H)]
        simple = [pts[0]]
        for p in pts[1:-1]:
            if abs(p[1] - simple[-1][1]) > 1.2 or p is pts[1]:
                simple.append(p)
        simple.append(pts[-1])
        outlines[tid] = [(round(x + t['shift'], 1), round(y - CROP, 1)) for x, y in simple]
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

    # ---------- towers ----------
    tower_rects = {}
    for tid, t in TOWERS.items():
        m = masks[tid]
        ytop = int(np.argmax(m.max(1) > 0)) - 2
        xa, xb = int(np.floor(t['x0'])) - 1, int(np.ceil(t['x1'])) + 1
        crop = src[ytop:, xa:xb]
        mm = m[ytop:, xa:xb]
        hidden = fg[ytop:, xa:xb]
        wt = ((mm > 0.5) & (hidden < 0.3)).astype(float)
        filled = push_pull(crop, wt)
        rgb = np.where(wt[..., None] > 0, crop, filled)
        save_rgba(f'{tid}.webp', rgb, mm, hi=with_detail(rgb, crop, hi_crop(src_hi, ytop, xa, xb), wt))
        crop_d = day[ytop:, xa:xb]
        rgb_d = np.where(wt[..., None] > 0, crop_d, push_pull(crop_d, wt))
        save_rgba(f'{tid}-day.webp', rgb_d, mm, hi=with_detail(rgb_d, crop_d, hi_crop(day_hi, ytop, xa, xb), wt))

        # Night: the windows already lit in the render, nothing else.
        def lights(c, inside, behind):
            warm = smooth(0.3, 0.5, (c[..., 0] - c[..., 2]) / np.maximum(c[..., 0], 1))
            bright = smooth(120, 200, lum(c))
            lit = warm * bright * (inside > 0.5) * (behind < 0.5)
            return np.clip(c * (0.45 + 0.75 * lit[..., None]) * lit[..., None] * 1.2, 0, 255)

        glow = lights(crop, mm, hidden)
        glow_hi = None if src_hi is None else lights(hi_crop(src_hi, ytop, xa, xb), up_mask(mm), up_mask(hidden))
        save_rgba(f'{tid}-lights.webp', glow, None, q=80, hi=glow_hi)
        y0 = ytop - CROP
        tower_rects[tid] = {
            'x': (xa + t['shift']) / N,
            'y': y0 / N,
            'w': (xb - xa) / N,
            'h': (H - ytop) / N,
        }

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
        wide[:, m : m + N] = solid(src_fg, fg_a)
        wide_a[:, m : m + N] = fg_a
        return wide, wide_a

    m_fg = round(N * MARGIN)
    fg_shown = (fg[fy:] > 0.5).astype(float)  # the band's middle shows the render where solid
    wide_d, wide_da = fg_band(day[fy:])
    save_rgba('fg-day.webp', wide_d, wide_da, q=82,
              hi=with_detail(wide_d, day[fy:], hi_crop(day_hi, fy), fg_shown, (m_fg, m_fg + N)))
    wide, wide_a = fg_band(src[fy:])
    save_rgba('fg.webp', wide, wide_a, q=82,
              hi=with_detail(wide, src[fy:], hi_crop(src_hi, fy), fg_shown, (m_fg, m_fg + N)))
    warm = smooth(0.32, 0.55, (wide[..., 0] - wide[..., 2]) / np.maximum(wide[..., 0], 1))
    bright = smooth(150, 215, lum(wide))
    lit = warm * bright * wide_a
    wide_l = np.clip(wide * lit[..., None] * 1.25, 0, 255)
    save_rgba('fg-lights.webp', wide_l, None, q=80)
    rect = {'x': -MARGIN, 'y': (fy - CROP) / N, 'w': 1 + 2 * MARGIN, 'h': (H - fy) / N}
    fg_rect = {'layer': {'file': 'fg.webp', 'dayFile': 'fg-day.webp', **rect}, 'lights': {'file': 'fg-lights.webp', **rect}}

    # ---------- sky ----------
    # Holes: the towers, and the solid foreground. Keyed trees in the city band stay in the sky
    # too, so nothing opens up there when the near trees slide past.
    solid_fg = (fg > 0.02) & (ys >= SOLID - 30)
    hole = (morph(towers_any, 6, True) > 0.02) | (morph(solid_fg.astype(float), 2, True) > 0.02)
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
        in_towers = morph(towers_any, 6, True) > 0.02
        edge = blur(in_towers.astype(float), 5)[..., None]
        for tid, (side, start) in {'tower-a': ('left', 1024), 'tower-b': ('right', 1037)}.items():
            t = TOWERS[tid]
            s0, e0 = int(t['x0']) - 7, int(t['x1']) + 8
            x = np.arange(s0, e0)
            if side == 'left':
                src_x = s0 - 1 - mirror_index(x - s0, s0)
            else:
                src_x = e0 + mirror_index(e0 - 1 - x, N - e0)
            land = src[:, src_x.astype(int)]
            v = smooth(start - 8, start + 6, ys)[..., None]
            w = v * np.clip((edge[:, s0:e0] - 0.2) / 0.8, 0, 1)
            sky[:, s0:e0] = np.where(in_towers[:, s0:e0, None], sky[:, s0:e0] * (1 - w) + land * w, sky[:, s0:e0])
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
    sky_d, land_d = day_sky(sky_band(day), (RIDGE_LEFT - CROP, RIDGE_RIGHT - CROP))
    wide_d, _ = widen(sky_d, RIDGE_LEFT - CROP, RIDGE_RIGHT - CROP)
    save_rgba('sky-day.webp', wide_d, None, q=86,
              hi=with_detail(wide_d, day[CROP:], hi_crop(day_hi, CROP), open_sky * land_d, (m_sky, m_sky + N)))
    sky = sky_band(src)
    wide, _ = widen(sky, RIDGE_LEFT - CROP, RIDGE_RIGHT - CROP)
    save_rgba('sky.webp', wide, None, q=86,
              hi=with_detail(wide, src[CROP:], hi_crop(src_hi, CROP), open_sky, (m_sky, m_sky + N)))

    manifest = {
        'frame': N * K,
        'margin': MARGIN,
        # dayFile: the same layer at about noon (the render as shot is the sunset).
        'sky': {'file': 'sky.webp', 'dayFile': 'sky-day.webp', 'x': -MARGIN, 'y': 0, 'w': 1 + 2 * MARGIN, 'h': 1},
        'towers': {
            tid: {
                'building': {'file': f'{tid}.webp', 'dayFile': f'{tid}-day.webp', **rect},
                'windows': {'file': f'{tid}-lights.webp', **rect},
                # Where the tower stands in the render, right of the spot it is drawn at.
                'offset': -TOWERS[tid]['shift'] / N,
            }
            for tid, rect in tower_rects.items()
        },
        'fg': fg_rect,
        'lamps': [[x / N, (y - CROP) / N] for x, y in LAMPS],
    }
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=2)
    print('manifest.json')
    for tid, pts in outlines.items():
        print(f'\n{tid} outline ({len(pts)} pts):')
        print('[' + ', '.join(f'[{x:g}, {y:g}]' for x, y in pts) + ']')


if __name__ == '__main__':
    main()
