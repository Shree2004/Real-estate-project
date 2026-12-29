"""
The four pictures of the Amenities panel: the clubhouse lounge, the pool deck, the park and the
arrival court, each a small scene of its own under the front page's sunset sky.

    blender -b --factory-startup --python tools/render/amenities.py -- [clubhouse wellness outdoors everyday]
        [--size 1200] [--samples 160] [--out dir]

Renders go to tools/render/cache/out/amenities/<slug>.png; publish_extras.py makes the page's files.
"""
import math
import os
import sys

import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import outside  # noqa: E402
from kit import *  # noqa: E402,F403

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
opts = {"size": 1200, "samples": 160, "out": os.path.join(HERE, "cache", "out", "amenities")}
names = []
while argv:
    a = argv.pop(0)
    if a.startswith("--"):
        opts[a[2:]] = argv.pop(0)
    else:
        names.append(a)

SUNSET = "qwantani_sunset_puresky_4k.hdr"
LATE = "qwantani_late_afternoon_puresky_4k.hdr"
TOWER = os.path.join(HERE, "cache", "tower")


def green():
    plain("soil", "#2a2119", 0.95)
    leaf("leaves", "#33511f", "#6f8c3b")
    leaf("grassBlade", "#4c6d28", "#87a146", 0.4)
    leaf("frond", "#3f5f26", "#7c9340", 0.35)
    plain("trunk", "#8a7257", 0.95, drift=0.5, grain=0.6)


def backdrop(eye, bearing, slide, light=1.5, tower=None, tower_light=1.2):
    """The front page's own evening behind it all: its sky (slid sideways to bring the part wanted
    into view) and one of our towers. bearing: which way the camera looks, degrees right of +y."""
    a = math.radians(bearing)
    d, w = 620, 1640
    im = os.path.join(TOWER, "sky-sunset.png")
    across = (math.cos(a), -math.sin(a))
    x, y = d * math.sin(a) + across[0] * slide * w, d * math.cos(a) + across[1] * slide * w
    card(im, x, y, eye - 0.304 * 0.4 * w, w, -bearing, light)
    if tower:
        tx, ty, tw = tower
        card(os.path.join(TOWER, "tower-a-sunset.png"), tx, ty, -4, tw, -bearing, tower_light)


def tree(x, y, scale=0.5, turn=0.0, z=0.0):
    model("jacaranda_tree", (x, y, z), turn, scale, pick="tree_LOD0")
    freshen("jacaranda_tree")
    model("jacaranda_tree", (x, y, z), turn, scale, pick="trunk_LOD0")


def cloth(name, ph, size, color, relief):
    """Cloth in a colour of our own: only the weave of the texture is kept."""
    return textured(name, ph, size, tint=color, sat=0.0, value=1.0, relief=relief, even=True)


def cushion(material, x0, x1, y0, y1, z0, z1, r=0.05, turn=None):
    return box(material, x0, x1, y0, y1, z0, z1, r, soft=True, turn=turn)


# ---------------------------------------------------------------- the clubhouse


def sofa(at, turn, width, cloth, accent):
    """A low modern sofa, facing -y before it is turned."""
    T = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    w, d = width / 2, 0.95
    box("walnutDark", -w + 0.06, w - 0.06, -d / 2 + 0.08, d / 2 - 0.06, 0.08, 0.15, 0.01, turn=T)
    for x in (-w + 0.2, w - 0.2):
        for y in (-d / 2 + 0.16, d / 2 - 0.16):
            box("brass", x - 0.02, x + 0.02, y - 0.02, y + 0.02, 0, 0.09, 0.003, turn=T)
    cushion(cloth, -w, w, -d / 2, d / 2, 0.15, 0.3, 0.045, turn=T)
    for s in (-1, 1):
        cushion(cloth, *sorted((s * w, s * (w - 0.2))), -d / 2, d / 2, 0.28, 0.6, 0.07, turn=T)
    cushion(cloth, -w + 0.02, w - 0.02, d / 2 - 0.22, d / 2, 0.28, 0.76, 0.07, turn=T)
    n = 3 if width > 2.2 else 2
    step = (width - 0.4) / n
    for k in range(n):
        x = -w + 0.2 + k * step
        cushion(cloth, x + 0.005, x + step - 0.005, -d / 2 - 0.01, d / 2 - 0.22, 0.29, 0.46, 0.055, turn=T)
        tilt = T @ spin((0, d / 2 - 0.26, 0.46), 11, "X")
        cushion(cloth, x + 0.015, x + step - 0.015, d / 2 - 0.4, d / 2 - 0.23, 0.45, 0.84, 0.075, turn=tilt)
    for s, c in ((-1, accent), (1, "linenCloth")):
        t2 = T @ Matrix.Translation((s * (w - 0.46), d / 2 - 0.47, 0.67)) @ Matrix.Rotation(math.radians(s * 14), 4, "Y") @ Matrix.Rotation(math.radians(-20), 4, "X")
        cushion(c, -0.22, 0.22, -0.055, 0.055, -0.22, 0.22, 0.052, turn=t2)


def clubhouse():
    s = begin()
    green()
    outside.world(s, LATE, 118, 1.3, ground=(0.16, 0.2, 0.1), most=40)
    tiles("floor", "#e2dcd1", 1.2, 1.2, 0.004, rough=0.1, vary=0.03, vein=0.22)
    plain("wall", "#e6ded0", 0.85, grain=0.05)
    plain("ceil", "#f1ece3", 0.9)
    textured("walnut", "walnut_veneer", 1.6, value=0.75, rough=(0.5, 0.2), relief=0.08)
    textured("walnutDark", "walnut_veneer", 1.6, value=0.4, rough=(0.5, 0.2), relief=0.08)
    fluted("slats", "walnut_veneer", 1.6, 0.07, value=0.7, rough=(0.5, 0.2))
    plain("brass", "#c79a55", 0.24, 1.0)
    plain("bronze", "#3b332b", 0.35, 0.8)
    tiles("bar", "#3f4a45", 3.0, 3.0, 0.0, rough=0.12, vein=0.5)
    pane("glassWall")
    cloth("cream", "curly_teddy_natural", 0.5, "#efe3cf", 0.5)
    cloth("linenCloth", "rough_linen", 0.5, "#d9c6a4", 0.4)
    cloth("moss", "velour_velvet", 0.6, "#5f6b45", 0.2)
    cloth("rust", "velour_velvet", 0.6, "#b0623a", 0.2)
    cloth("rug", "curly_teddy_natural", 0.6, "#c4b293", 0.9)
    plain("felt", "#1f5a4c", 0.95, grain=0.1)
    plain("ivory", "#f2ece0", 0.2)
    for i, c in enumerate(("#c0392b", "#d9a441", "#20466e", "#7a3b69", "#1b1b1b")):
        plain(f"ball{i}", c, 0.12)
    cloth("curtainCloth", "rough_linen", 0.8, "#efe6d6", 0.2)
    glow("led", "#ffcf96", 14, 3)
    glow("bulb", "#ffdcae", 30, 5)
    glow("strip", "#ffc98c", 22, 6)

    W, D, H = 6.0, 13.0, 4.6
    box("floor", -W, W, -2, D, -0.1, 0)
    box("ceil", -W - 0.3, W, -2, D, H, H + 0.1)
    # A raised coffer with a warm line of light round it.
    box("ceil", -W, W, -2, D, H - 0.02, H, 0)
    for x0, x1, y0, y1 in ((-W, -3.9, -2, D), (3.9, W, -2, D), (-3.9, 3.9, 9.4, D)):
        box("ceil", x0, x1, y0, y1, H - 0.28, H - 0.01, 0.006)
    box("led", -3.86, -3.83, -2, 9.4, H - 0.13, H - 0.09, 0)
    box("led", 3.83, 3.86, -2, 9.4, H - 0.13, H - 0.09, 0)
    box("led", -3.8, 3.8, 9.36, 9.39, H - 0.13, H - 0.09, 0)
    # Left: glass from floor to ceiling, with sheer curtains drawn back, and a garden beyond.
    for y in np.arange(-1.6, D, 2.4):
        box("bronze", -W - 0.06, -W + 0.06, y - 0.035, y + 0.035, 0, H)
    for z in (0.02, 3.2, H - 0.3):
        box("bronze", -W - 0.05, -W + 0.05, -2, D, z, z + 0.07)
    box("glassWall", -W - 0.01, -W + 0.01, -2, D, 0, H, 0)
    rnd = np.random.default_rng(4)
    for y0, y1 in ((0.2, 1.1), (4.9, 5.9), (9.9, 10.7), (12.2, 12.95)):
        n = 90
        ys = np.linspace(y0, y1, n)
        xs = -W + 0.24 + 0.055 * np.sin(np.linspace(0, (y1 - y0) * 48, n)) + rnd.normal(0, 0.003, n)
        v = [(x, y, z) for z in (0.02, H - 0.3) for x, y in zip(xs, ys)]
        ob = mesh("curtainCloth", v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], "curtainCloth", smooth=True)
        ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.004
    for k, (x, y) in enumerate(((-12.5, 9.5), (-15.5, 15.5), (-19, 20), (-11.5, 19.5))):
        palm((x, y, -0.2), 4.4 + 0.5 * (k % 3), 80 + k, 0.9)
    for k in range(5):
        tree(-30 - k * 7, 24 + k * 9, 0.6, k * 70, -0.3)
    backdrop(1.45, -40, 0.18, 2.6)
    textured("lawnGround", "leafy_grass", 2.0, sat=1.1, value=0.7)
    box("lawnGround", -60, -W - 0.1, -30, 60, -0.4, -0.12, 0)
    hedge("leaves", -9.4, -8.6, -4, 24, -0.2, 0.55, rnd)
    # Back: fluted walnut either side of the café bar, its stone back lit from above.
    box("slats", -W, -2.7, D - 0.1, D, 0, H)
    box("slats", 2.7, W, D - 0.1, D, 0, H)
    box("walnut", -2.7, 2.7, D - 0.12, D, 2.95, H)
    box("bar", -2.7, 2.7, D + 0.35, D + 0.45, 0, 3)
    box("wall", -2.75, -2.7, D - 0.1, D + 0.45, 0, 3)
    box("wall", 2.7, 2.75, D - 0.1, D + 0.45, 0, 3)
    for z in (1.35, 1.85, 2.35):
        box("walnut", -2.5, 2.5, D + 0.1, D + 0.36, z, z + 0.035)
        box("strip", -2.48, 2.48, D + 0.33, D + 0.345, z - 0.012, z - 0.002, 0)
        for k in range(26):
            x = -2.4 + k * 0.19 + rnd.uniform(-0.03, 0.03)
            if rnd.random() < 0.22:
                continue
            h, r = rnd.uniform(0.13, 0.32), rnd.uniform(0.028, 0.045)
            m = ["brass", "ivory", "bronze", "glassWall", "rust", "moss"][int(rnd.integers(6))]
            lathe(m, (x, D + 0.22, z + 0.036), [(r * 0.9, 0), (r, 0.01), (r, h * 0.6), (r * 0.35, h * 0.76), (r * 0.35, h)], 20)
    box("bar", -2.4, 2.4, D - 1.5, D - 0.95, 1.02, 1.08, 0.006)
    box("slats", -2.3, 2.3, D - 1.4, D - 1.0, 0.08, 1.02)
    box("bronze", -2.25, 2.25, D - 1.36, D - 1.0, 0, 0.08)
    box("strip", -2.3, 2.3, D - 1.45, D - 1.43, 0.985, 1.0, 0)
    for x in (-1.8, -0.6, 0.6, 1.8):
        lathe("cream", (x, D - 1.95, 0.7), [(0.02, 0), (0.17, 0.0), (0.19, 0.03), (0.19, 0.07), (0.16, 0.1), (0.0, 0.1)], 40)
        lathe("brass", (x, D - 1.95, 0), [(0.17, 0), (0.17, 0.012), (0.022, 0.03), (0.018, 0.7)], 32)
        ring("brass", (x, D - 1.95, 0.24), 0.13, 0.008)
    for x in (-1.35, 0, 1.35):
        rod("bronze", (x, D - 1.2, 2.35), (x, D - 1.2, H - 0.28), 0.006)
        lathe("brass", (x, D - 1.2, 2.1), [(0.17, 0), (0.165, 0.05), (0.1, 0.17), (0.03, 0.24), (0.0, 0.25)], 40)
        lathe("bulb", (x, D - 1.2, 2.105), [(0.0, 0), (0.12, 0), (0.12, 0.012), (0.0, 0.012)], 32)
        lamp("SPOT", (x, D - 1.2, 2.08), 40, "#ffcf98", 0.08, (x, D - 1.2, 0), 120)
    # Right: the library, floor to ceiling.
    y0, y1 = 2.6, 11.0
    box("walnut", W - 0.42, W, y0 - 0.06, y0, 0, 3.95)
    box("walnutDark", W - 0.05, W, y0, y1, 0, 3.95)
    box("slats", W - 0.1, W, -2, y0 - 0.06, 0, H)
    box("slats", W - 0.1, W, y1 + 0.06, D, 0, H)
    bays = np.linspace(y0, y1, 8)
    for y in bays[1:]:
        box("walnut", W - 0.42, W, y, y + 0.05, 0, 3.95)
    books = ["linenCloth", "rust", "moss", "ivory", "bar", "walnutDark", "cream", "curtainCloth"]
    for i, z in enumerate((0.0, 0.55, 1.1, 1.65, 2.2, 2.75, 3.3, 3.9)):
        box("walnut", W - 0.42, W, y0, y1, z, z + 0.045)
        if i == 7:
            continue
        if i:
            box("strip", W - 0.38, W - 0.366, y0, y1, z + 0.5, z + 0.508, 0)
        for a, b in zip(bays, bays[1:]):
            y = a + 0.08
            stop = b - rnd.choice([0.05, 0.12, 0.5, 0.7])
            if i == 0:
                box("walnut", W - 0.43, W - 0.41, a + 0.01, b - 0.01, 0.06, 0.54, 0.004)
                box("brass", W - 0.445, W - 0.43, (a + b) / 2 - 0.12, (a + b) / 2 + 0.12, 0.42, 0.435, 0.002)
                continue
            while y < stop:
                w = rnd.uniform(0.022, 0.05)
                h = rnd.uniform(0.24, 0.4)
                box(books[int(rnd.integers(len(books)))], W - 0.36, W - 0.36 + rnd.uniform(0.17, 0.22), y, y + w - 0.003, z + 0.045, z + 0.045 + h, 0.003)
                y += w
            if stop < b - 0.4:
                lathe(["ivory", "brass", "rust"][int(rnd.integers(3))], (W - 0.24, (stop + b) / 2, z + 0.045), [(0.05, 0), (0.1, 0.06), (0.11, 0.13), (0.06, 0.22), (0.045, 0.27), (0.055, 0.29)], 40)
    # The lounge: two sofas and two chairs round a low table.
    box("rug", -3.6, 2.2, 3.0, 7.6, 0, 0.022, 0.008)
    sofa((-0.7, 7.05, 0.02), 0, 2.9, "cream", "rust")
    sofa((-3.25, 5.2, 0.02), 90, 2.2, "cream", "moss")
    model("mid_century_lounge_chair", (1.75, 5.9, 0.02), -118, 0.86)
    model("modern_arm_chair_01", (1.55, 4.35, 0.02), -72, 0.86)
    lathe("walnut", (-0.75, 5.2, 0.02), [(0.0, 0), (0.44, 0), (0.44, 0.27), (0.62, 0.29), (0.62, 0.33), (0, 0.33)], 80)
    lathe("bar", (-0.05, 4.72, 0.02), [(0.0, 0), (0.24, 0), (0.24, 0.2), (0.33, 0.21), (0.33, 0.24), (0, 0.24)], 64)
    model("ceramic_vase_02", (-0.85, 5.3, 0.355), 20, 0.9)
    model("shrub_04", (-0.85, 5.3, 0.6), 40, 2.0, pick="shrub_04_c")
    for k, m in enumerate(("moss", "linenCloth", "rust")):
        box(m, -0.62 + 0.01 * k, -0.34 - 0.012 * k, 4.95, 5.15 - 0.01 * k, 0.352 + 0.03 * k, 0.38 + 0.03 * k, 0.003, turn=spin((-0.48, 5.05, 0), 12 - 9 * k))
    # Billiards beyond, under a long lamp.
    cx, cy = 3.05, 9.0
    box("walnut", cx - 0.72, cx + 0.72, cy - 1.3, cy + 1.3, 0.62, 0.8, 0.03)
    box("felt", cx - 0.6, cx + 0.6, cy - 1.18, cy + 1.18, 0.8, 0.806, 0)
    for x0, x1, a, b in ((-0.72, -0.6, -1.3, 1.3), (0.6, 0.72, -1.3, 1.3), (-0.72, 0.72, -1.3, -1.18), (-0.72, 0.72, 1.18, 1.3)):
        box("walnut", cx + x0, cx + x1, cy + a, cy + b, 0.78, 0.85, 0.012)
    for x in (-0.55, 0.55):
        for y in (-1.05, 0, 1.05):
            box("walnutDark", cx + x - 0.07, cx + x + 0.07, cy + y - 0.07, cy + y + 0.07, 0, 0.63, 0.012)
    for k in range(9):
        p = (cx + rnd.uniform(-0.45, 0.45), cy + rnd.uniform(-0.95, 0.9), 0.835)
        lathe("ivory" if k == 0 else f"ball{k % 5}", p, [(0.029 * math.sin(t), -0.029 * math.cos(t)) for t in np.linspace(0, math.pi, 13)], 24)
    box("bronze", cx - 0.08, cx + 0.08, cy - 0.9, cy + 0.9, 1.95, 2.02, 0.01)
    box("led", cx - 0.06, cx + 0.06, cy - 0.88, cy + 0.88, 1.935, 1.95, 0)
    for y in (-0.7, 0.7):
        rod("bronze", (cx, cy + y, 2.02), (cx, cy + y, H - 0.28), 0.005)
    # Rings of light over the lounge.
    for r, z, dx in ((1.15, 3.35, 0), (0.78, 3.0, 0.25), (0.48, 2.72, -0.15)):
        c = (-0.8 + dx, 5.4, z)
        ring("brass", c, r, 0.028)
        ring("bulb", (c[0], c[1], z - 0.025), r, 0.016)
        for a in (0.4, 2.5, 4.6):
            rod("brass", (c[0] + r * math.cos(a), c[1] + r * math.sin(a), z), (-0.8, 5.4, H - 0.02), 0.003, 8)
    lathe("brass", (-0.8, 5.4, H - 0.06), [(0.16, 0), (0.16, 0.05), (0.0, 0.05)], 40)
    # Plants.
    for x, y, h, t, p in ((-5.1, 8.7, 1.9, 0, "_d"), (4.6, 12.1, 1.75, 90, "_d"), (-4.9, 1.9, 1.3, 40, "_c")):
        lathe("ivory", (x, y, 0), [(0.0, 0), (0.2, 0), (0.27, 0.1), (0.3, 0.3), (0.27, 0.5), (0.25, 0.5), (0.25, 0.44), (0, 0.44)], 48)
        model("pachira_aquatica_01", (x, y, 0.4), t, 1.25 if p == "_d" else 1.4, pick=p)
    lamp("SUN", (0, 0, 10), 5.5, "#ffd5a0", 1.2, (7.2, 3.2, 5.6))
    lamp("AREA", (-W + 0.5, 5, 2.3), 170, "#dfe9ff", 4, (0, 5.4, 1.2), wide=7)
    camera((1.5, -0.1, 1.5), (-0.95, 8, 1.5), 24, 5.6, 4.0, shift=0.0)
    return dict(exposure=0.3, kelvin=5900)


# ---------------------------------------------------------------- the pool deck


def lounger(x, y, turn, z=0.0):
    T = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    w = 0.36
    for s in (-1, 1):
        box("teak", *sorted((s * w, s * (w - 0.05))), -1.0, 0.95, 0.24, 0.31, 0.008, turn=T)
        for yy in (-0.9, 0.75):
            box("teak", *sorted((s * w, s * (w - 0.05))), yy - 0.03, yy + 0.03, 0, 0.25, 0.006, turn=T)
    for k in range(13):
        yy = -0.95 + k * 0.1
        box("teak", -w + 0.05, w - 0.05, yy, yy + 0.07, 0.27, 0.295, 0.004, turn=T)
    cushion("canvas", -w + 0.01, w - 0.01, -1.0, 0.27, 0.31, 0.41, 0.035, turn=T)
    B = T @ spin((0, 0.27, 0.33), 38, "X")
    box("teak", -w + 0.03, w - 0.03, 0.27, 0.98, 0.285, 0.31, 0.005, turn=B)
    cushion("canvas", -w + 0.01, w - 0.01, 0.26, 1.0, 0.31, 0.41, 0.035, turn=B)
    cushion("towel", -0.24, 0.24, 0.72, 0.96, 0.41, 0.5, 0.04, turn=B)


def parasol(x, y, h=2.65, r=1.55, lean=0):
    T = spin((x, y, 0), lean, "Y")
    lathe("teak", (x, y, 0), [(0.028, 0), (0.028, h + 0.06), (0.0, h + 0.09)], 20, turn=T)
    lathe("stoneBase", (x, y, 0), [(0.28, 0), (0.28, 0.07), (0.05, 0.09), (0.05, 0.3)], 40)
    n = 8
    v, f = [(x, y, h)], []
    for k in range(n * 6):
        a = 2 * math.pi * k / (n * 6)
        flat = math.cos(math.pi / n) / math.cos((a % (2 * math.pi / n)) - math.pi / n)
        for t in (0.5, 1.0):
            sag = 0.035 * (1 - abs(2 * ((k % 6) / 6) - 1)) * t
            v.append((x + r * t * flat * math.cos(a), y + r * t * flat * math.sin(a), h - 0.5 * t ** 1.15 - sag))
    m = n * 6
    for k in range(m):
        a, b = 1 + 2 * k, 1 + 2 * ((k + 1) % m)
        f += [(0, a, b), (a, a + 1, b + 1, b)]
    ob = mesh("canvas", [T @ Vector(p) for p in v], f, "parasolCloth", smooth=True)
    ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.006
    # The hanging edge.
    v, f = [], []
    for k in range(m):
        a = 2 * math.pi * k / m
        flat = math.cos(math.pi / n) / math.cos((a % (2 * math.pi / n)) - math.pi / n)
        sag = 0.035 * (1 - abs(2 * ((k % 6) / 6) - 1))
        for dz in (0, -0.15):
            v.append((x + r * flat * math.cos(a), y + r * flat * math.sin(a), h - 0.5 - sag + dz))
        f.append((2 * k, 2 * ((k + 1) % m), 2 * ((k + 1) % m) + 1, 2 * k + 1))
    mesh("canvas", [T @ Vector(p) for p in v], f, "parasolCloth", smooth=False)
    for k in range(n):
        a = 2 * math.pi * k / n
        rod("teak", T @ Vector((x, y, h - 0.02)), T @ Vector((x + r * 0.98 * math.cos(a), y + r * 0.98 * math.sin(a), h - 0.53)), 0.009, 8)


def lantern(x, y, h=0.5):
    w = 0.11
    for sx in (-1, 1):
        for sy in (-1, 1):
            box("bronze", x + sx * w - 0.008, x + sx * w + 0.008, y + sy * w - 0.008, y + sy * w + 0.008, 0, h, 0.002)
    box("bronze", x - w - 0.01, x + w + 0.01, y - w - 0.01, y + w + 0.01, h, h + 0.025, 0.004)
    box("bronze", x - w - 0.01, x + w + 0.01, y - w - 0.01, y + w + 0.01, 0, 0.02, 0.004)
    lathe("ivory", (x, y, 0.02), [(0, 0), (0.045, 0), (0.045, h * 0.42), (0, h * 0.42)], 24)
    lathe("flame", (x, y, 0.03 + h * 0.42), [(0.0, 0), (0.014, 0.018), (0.009, 0.045), (0, 0.075)], 12)
    lamp("POINT", (x, y, 0.1 + h * 0.42), 5, "#ffb060", 0.03)


def pavilion(x0, x1, y0, y1, h):
    """A long low roof on slim posts, its timber underside washed with light."""
    box("whiteStone", x0 - 0.5, x1 + 0.5, y0 - 0.5, y1 + 0.5, 0, 0.16, 0.01)
    box("roof", x0 - 0.7, x1 + 0.7, y0 - 0.7, y1 + 0.7, h, h + 0.3, 0.01)
    box("teakSoffit", x0 - 0.62, x1 + 0.62, y0 - 0.62, y1 + 0.62, h - 0.03, h, 0)
    for x in np.linspace(x0, x1, 5):
        for y in (y0, y1):
            box("bronze", x - 0.07, x + 0.07, y - 0.07, y + 0.07, 0.16, h, 0.006)
    box("slats", x0, x1, y1 - 0.12, y1, 0.16, h - 0.02)
    box("strip", x0, x1, y1 - 0.3, y1 - 0.24, h - 0.06, h - 0.03, 0)
    for x in np.linspace(x0 + 0.8, x1 - 0.8, 7):
        for y in (y0 + 0.7, (y0 + y1) / 2):
            lathe("led", (x, y, h - 0.045), [(0, 0), (0.05, 0), (0.05, 0.012), (0, 0.012)], 20)
            lamp("SPOT", (x, y, h - 0.06), 55, "#ffc583", 0.05, (x, y, 0), 110)


def wellness():
    s = begin()
    green()
    rnd = np.random.default_rng(8)
    outside.world(s, SUNSET, 150, 1.15, ground=(0.05, 0.06, 0.04), most=60)
    tiles("deck", "#b9a88e", 1.2, 0.6, 0.006, rough=0.4, vary=0.14, offset=0.5)
    tiles("whiteStone", "#d5c8b2", 1.8, 0.5, 0.004, rough=0.35, vary=0.06)
    tiles("mosaic", "#5cb7c4", 0.06, 0.06, 0.005, rough=0.25, vary=0.4, seam=1.25)
    textured("timberDeck", "wood_floor_deck", 2.2, sat=0.7, value=0.8, rough=(0.8, 0.2), turn=math.pi / 2)
    textured("teak", "white_oak_veneer", 1.2, tint="#c08e5c", rough=(0.6, 0.3), relief=0.1)
    textured("teakSoffit", "white_oak_veneer", 1.6, tint="#c4884e", rough=(0.6, 0.3), relief=0.1)
    fluted("slats", "walnut_veneer", 1.6, 0.09, value=0.8, rough=(0.5, 0.25))
    cloth("canvas", "rough_linen", 0.7, "#efe4d0", 0.3)
    cloth("towel", "waffle_pique_cotton", 0.4, "#c77742", 0.5)
    cloth("parasolCloth", "rough_linen", 0.8, "#eddcbc", 0.15)
    plain("roof", "#e9e1d3", 0.6)
    plain("stoneBase", "#b7ab98", 0.7, grain=0.2)
    plain("bronze", "#3b332b", 0.35, 0.8)
    plain("ivory", "#f2ece0", 0.4)
    glow("flame", "#ffb35c", 90, 14)
    glow("led", "#ffd09a", 20, 6)
    glow("strip", "#ffbe7a", 40, 7)
    glow("poolLight", "#d6fbff", 60, 10)
    water("water", "#cdf0f2", 0.16)
    px0, px1, py0, py1, dz = -3.4, 3.1, 1.2, 23.0, 1.35
    # The deck round the pool.
    for a in ((-20, px0 - 0.45, -6, 40), (px1 + 0.45, 4.2, -6, 40), (px0 - 0.45, px1 + 0.45, -6, py0 - 0.45), (px0 - 0.45, px1 + 0.45, py1 + 0.45, 40), (8.4, 24, -6, 40)):
        box("deck", *a, -0.3, 0, 0)
    box("timberDeck", 4.2, 8.4, -6, 24.5, -0.3, 0.012, 0)
    box("deck", 4.2, 8.4, 24.5, 40, -0.3, 0, 0)
    for a in ((px0 - 0.45, px0, py0 - 0.45, py1 + 0.45), (px1, px1 + 0.45, py0 - 0.45, py1 + 0.45), (px0, px1, py0 - 0.45, py0), (px0, px1, py1, py1 + 0.45)):
        box("whiteStone", *a, -0.3, 0.03, 0.012)
    box("mosaic", px0 - 0.2, px1 + 0.2, py0 - 0.2, py1 + 0.2, -dz - 0.1, -dz, 0)
    for a in ((px0 - 0.2, px0, py0, py1), (px1, px1 + 0.2, py0, py1), (px0, px1, py0 - 0.2, py0), (px0, px1, py1, py1 + 0.2)):
        box("mosaic", *a, -dz, 0.0, 0)
    mesh("water", [(px0, py0, -0.07), (px1, py0, -0.07), (px1, py1, -0.07), (px0, py1, -0.07)], [(0, 1, 2, 3)], "water")
    for y in np.arange(py0 + 2.2, py1, 3.6):
        for x, d in ((px0 + 0.012, 1), (px1 - 0.012, -1)):
            lathe("poolLight", (0, 0, 0), [(0, 0), (0.09, 0), (0.09, 0.01), (0, 0.01)], 24, turn=Matrix.Translation((x, y, -0.6)) @ Matrix.Rotation(math.radians(90 * d), 4, "Y"))
            lamp("SPOT", (x + d * 0.05, y, -0.6), 95, "#aef4ff", 0.08, (x + d * 3, y, -0.75), 150)
    # Loungers and parasols on the timber, looking at the water.
    for k, y in enumerate((3.3, 6.9, 10.5, 14.1, 17.7, 21.3)):
        lounger(5.75, y - 0.72, -90)
        lounger(5.75, y + 0.72, -90)
        lathe("teak", (5.35, y, 0.01), [(0.0, 0), (0.19, 0), (0.19, 0.36), (0.22, 0.37), (0.22, 0.4), (0, 0.4)], 40)
        if k == 0:
            model("ceramic_vase_02", (5.35, y, 0.41), 0, 0.55)
        parasol(6.75, y, 2.65, 1.5)
    # Left: a planted bed with palms, lit from below.
    box("whiteStone", -7.6, -5.0, -6, 25, 0, 0.32, 0.01)
    box("soil", -7.45, -5.15, -6, 25, 0.3, 0.34, 0)
    hedge("leaves", -7.4, -6.7, -6, 25, 0.3, 1.25, rnd, 700)
    for k, y in enumerate((4.4, 8.6, 12.8, 17.0, 21.2)):
        palm((-6.0, y, 0.3), 5.0 + 0.5 * math.sin(k * 2.1), 20 + k, 0.95)
        lathe("led", (-5.55, y - 0.5, 0.34), [(0, 0), (0.05, 0), (0.05, 0.02), (0, 0.02)], 16)
        lamp("SPOT", (-5.5, y - 0.6, 0.4), 170, "#ffbd78", 0.05, (-6.0, y, 4.6), 60)
    for k in range(70):
        x, y = rnd.uniform(-6.6, -5.25), rnd.uniform(0.5, 24.5)
        model("fern_02", (x, y, 0.32), rnd.uniform(0, 360), rnd.uniform(0.5, 0.85), pick=["_a", "_b", "_c"][k % 3])
    for x, y in ((-4.35, 1.6), (-4.4, 1.95), (3.86, 0.9)):
        lantern(x, y, 0.56 if y < 1.7 else 0.4)
    # The far end: a yoga pavilion, palms, and the towers over the trees.
    pavilion(-5.6, 5.8, 27.5, 32.5, 3.3)
    for k, x in enumerate((-9.5, 8.6, 11.4)):
        palm((x, 27 + 2 * (k % 2), 0), 6.2 + k * 0.4, 40 + k)
    for k in range(13):
        tree(-34 + k * 5.6 + rnd.uniform(-1, 1), 43 + rnd.uniform(-3, 5), rnd.uniform(0.42, 0.62), rnd.uniform(0, 360), -0.5)
    box("soil", -80, 80, 38, 90, -0.6, -0.2, 0)
    hedge("leaves", 9.4, 10.2, -6, 26, 0, 1.9, rnd, 500, 0.06)
    backdrop(1.75, 5, -0.12, 1.6, (-20, 250, 50))
    lamp("SUN", (0, 0, 10), 3.4, "#ffb070", 1.6, (-6.4, -5.2, 7.4))
    camera((-1.5, -3.2, 1.75), (0.7, 14, 1.35), 24, 9, 8, shift=0.055)
    return dict(exposure=0.2, kelvin=6300)


# ---------------------------------------------------------------- the park


def bench(x, y, turn):
    T = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    for k in range(4):
        box("teak", -0.85, 0.85, -0.22 + k * 0.115, -0.13 + k * 0.115, 0.42, 0.455, 0.006, turn=T)
    B = T @ spin((0, 0.24, 0.45), -14, "X")
    for k in range(3):
        box("teak", -0.85, 0.85, 0.235, 0.265, 0.55 + k * 0.115, 0.645 + k * 0.115, 0.006, turn=B)
    for s in (-0.7, 0.7):
        box("bronze", s - 0.025, s + 0.025, -0.24, 0.24, 0.38, 0.42, 0.004, turn=T)
        box("bronze", s - 0.025, s + 0.025, -0.22, -0.17, 0, 0.4, 0.004, turn=T)
        box("bronze", s - 0.025, s + 0.025, 0.17, 0.22, 0, 0.4, 0.004, turn=T)
        box("bronze", s - 0.025, s + 0.025, 0.21, 0.235, 0.4, 0.9, 0.004, turn=B)


def bollard(x, y):
    lathe("bronze", (x, y, 0), [(0.05, 0), (0.05, 0.62)], 24)
    lathe("lampRing", (x, y, 0.62), [(0.047, 0), (0.047, 0.07)], 24)
    lathe("bronze", (x, y, 0.69), [(0, 0), (0.055, 0), (0.055, 0.03), (0, 0.035)], 24)
    lamp("POINT", (x, y, 0.8), 9, "#ffbf7a", 0.05)


def playhouse(x, y, turn):
    """A timber climbing tower with a slide, and a swing beside it."""
    T = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    at = lambda p: T @ Vector(p)
    for a in (-0.7, 0.7):
        for b in (-0.7, 0.7):
            box("teak", a - 0.05, a + 0.05, b - 0.05, b + 0.05, 0, 2.6, 0.01, turn=T)
    box("teak", -0.8, 0.8, -0.8, 0.8, 1.25, 1.33, 0.01, turn=T)
    for b in (-0.72, 0.72):
        for k in range(9):
            box("teak", -0.62 + k * 0.155 - 0.03, -0.62 + k * 0.155 + 0.03, b - 0.015, b + 0.015, 1.33, 1.95, 0.004, turn=T)
        box("teak", -0.75, 0.75, b - 0.03, b + 0.03, 1.93, 2.0, 0.006, turn=T)
    v = [at(p) for p in ((-1, -1, 2.55), (1, -1, 2.55), (1, 1, 2.55), (-1, 1, 2.55), (0, -1, 3.3), (0, 1, 3.3))]
    ob = mesh("sail", v, [(0, 3, 5, 4), (1, 4, 5, 2)], "sail")
    ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.04
    n = 16
    pts = []
    for k in range(n + 1):
        t = k / n
        pts.append((0.8 + 2.5 * t, 1.3 * (1 - t) ** 1.35 + 0.22 + 0.06 * max(0, t - 0.85) * 6))
    prof = [(-0.3, 0.2), (-0.27, 0.02), (-0.2, 0.0), (0.2, 0.0), (0.27, 0.02), (0.3, 0.2)]
    v = [at((px, w, z + h)) for px, z in pts for w, h in prof]
    m = len(prof)
    ob = mesh("slide", v, [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(n) for j in range(m - 1)], "slide", smooth=True)
    ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.025
    for k in range(5):
        rod("bronze", at((-0.85 - 0.12 * (4 - k), -0.35, 0.22 + k * 0.25)), at((-0.85 - 0.12 * (4 - k), 0.35, 0.22 + k * 0.25)), 0.018)
    for s in (-0.35, 0.35):
        rod("bronze", at((-1.45, s, 0)), at((-0.8, s, 1.4)), 0.022)
    # The swing.
    for w in (2.2, 5.0):
        for d in (-0.75, 0.75):
            rod("teak", at((d, w, 0)), at((0, w, 2.45)), 0.05)
    rod("teak", at((0, 2.1, 2.45)), at((0, 5.1, 2.45)), 0.055)
    for w in (3.0, 4.2):
        for d in (-0.2, 0.2):
            rod("bronze", at((0, w + d, 2.42)), at((0, w + d, 0.5)), 0.008, 8)
        box("slide", -0.11, 0.11, w - 0.24, w + 0.24, 0.47, 0.5, 0.01, turn=T)


def outdoors():
    s = begin()
    green()
    rnd = np.random.default_rng(12)
    outside.world(s, LATE, 176, 1.1, ground=(0.06, 0.08, 0.04), most=60)
    textured("track", "rubberized_track", 1.4, tint="#e9c3a6", value=1.5, sat=0.62, relief=0.4)
    tiles("edge", "#d9cfbd", 0.6, 0.6, 0.006, rough=0.6)
    textured("ground", "leafy_grass", 1.6, sat=1.15, value=0.62, tint="#c7d69a")
    textured("teak", "white_oak_veneer", 1.2, tint="#b98a5c", rough=(0.6, 0.35), relief=0.15)
    plain("bronze", "#37312b", 0.4, 0.7)
    plain("sail", "#e9dfcc", 0.8)
    plain("slide", "#e0a33e", 0.3)
    plain("court", "#3e6f86", 0.75, drift=0.1)
    plain("courtOut", "#5f8f6b", 0.8, drift=0.1)
    plain("line", "#f1efe8", 0.7)
    plain("sand", "#d9c49a", 0.95, drift=0.2, grain=0.5)
    leaf("bloom", "#d7743f", "#f0c26a", 0.3)
    leaf("bloom2", "#f3e9dc", "#e2a3a0", 0.3)
    glow("lampRing", "#ffc98a", 30, 9)

    line = lambda y: 1.0 + 2.3 * math.sin((y + 1.5) / 8.5) + 0.03 * max(0, y) ** 1.35
    half = 1.35

    def ribbon(material, off0, off1, z, y0=-4.0, y1=52.0, n=160):
        v, f = [], []
        for k in range(n + 1):
            y = y0 + (y1 - y0) * k / n
            d = Vector((line(y + 0.05) - line(y - 0.05), 0.1)).normalized()
            for o in (off0, off1):
                v.append((line(y) + d[1] * o, y - d[0] * o, z))
            if k < n:
                f.append((2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2))
        ob = mesh(material, v, f, material)
        ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.03
        ob.modifiers["thick"].offset = -1

    ribbon("track", -half, half, 0.02)
    ribbon("edge", -half - 0.16, -half, 0.05)
    ribbon("edge", half, half + 0.16, 0.05)
    ribbon("line", -0.03, 0.03, 0.0225)
    box("ground", -70, 70, -8, 90, -0.3, 0, 0)
    ys = np.linspace(-5, 55, 600)
    cl = np.stack([[line(y) for y in ys], ys], 1)
    beds = [(-5.4, 8.5, 1.5), (6.2, 5.2, 1.3), (-3.9, 17.5, 1.3)]
    court = (-22.5, -9.5, 20, 46)
    play = (11.2, 17.0, 5.4)

    def grassy(x, y):
        if np.min(np.hypot(cl[:, 0] - x, cl[:, 1] - y)) < half + 0.19:
            return False
        if any(math.hypot(x - a, y - b) < r for a, b, r in beds):
            return False
        if court[0] - 1 < x < court[1] + 1 and court[2] - 1 < y < court[3] + 1:
            return False
        return math.hypot((x - play[0]) / 1.2, y - play[1]) > play[2]

    print("grass", lawn("grassBlade", grassy, -14, 16, -2, 34, rnd, near=9, height=0.055, patch=0.25, blades=120))
    for a, b, r in beds:
        lathe("edge", (a, b, 0), [(r, 0), (r, 0.1), (r - 0.1, 0.1), (r - 0.1, 0.05)], 72, smooth=False)
        lathe("soil", (a, b, 0), [(0, 0.02), (r - 0.1, 0.05)], 48)
        n = 5200
        t, q = rnd.uniform(0, 2 * math.pi, n), np.sqrt(rnd.random(n)) * (r - 0.12)
        h = 0.55 * np.sqrt(np.clip(1 - (q / r) ** 2, 0, 1)) + 0.12
        p = np.stack([a + q * np.cos(t), b + q * np.sin(t), h * rnd.uniform(0.35, 1, n)], 1)
        link(bpy.data.objects.new("bed", quads("bed", scraps(p, rnd, 0.05), "leaves")))
        k = rnd.random(n) < 0.34
        top = p[k].copy()
        top[:, 2] = h[k] + rnd.uniform(0, 0.06, k.sum())
        half_ = len(top) // 2
        link(bpy.data.objects.new("bed", quads("bed", scraps(top[:half_], rnd, 0.035), "bloom")))
        link(bpy.data.objects.new("bed", quads("bed", scraps(top[half_:], rnd, 0.035), "bloom2")))
    for y in (2.4, 7.4, 12.4, 17.4, 22.4, 28.0):
        bollard(line(y) - half - 0.42, y)
        bollard(line(y + 2.5) + half + 0.42, y + 2.5)
    bench(line(6.4) - 2.55, 6.6, 68)
    bench(line(13.4) + 2.4, 13.6, -70)
    # The sand yard for children, and the tennis court.
    lathe("sand", (play[0], play[1], 0), [(0, 0.015), (play[2] - 0.3, 0.01)], 72)
    playhouse(play[0] - 0.4, play[1] - 1.4, 205)
    box("courtOut", *court[:2], *court[2:], 0, 0.012, 0)
    cx, cy = (court[0] + court[1]) / 2, (court[2] + court[3]) / 2
    box("court", cx - 5.49, cx + 5.49, cy - 11.89, cy + 11.89, 0, 0.018, 0)
    for x in (-5.49, -4.12, 4.12, 5.49):
        box("line", cx + x - 0.03, cx + x + 0.03, cy - 11.89, cy + 11.89, 0, 0.022, 0)
    for y in (-11.89, -6.4, 6.4, 11.89):
        box("line", cx - (4.12 if abs(y) < 7 else 5.49), cx + (4.12 if abs(y) < 7 else 5.49), cy + y - 0.03, cy + y + 0.03, 0, 0.022, 0)
    box("line", cx - 6.2, cx + 6.2, cy - 0.01, cy + 0.01, 0.86, 0.94, 0)
    for z in np.arange(0.06, 0.86, 0.08):
        box("bronze", cx - 6.2, cx + 6.2, cy - 0.003, cy + 0.003, z, z + 0.006, 0)
    for x in (-6.2, 6.2):
        rod("bronze", (cx + x, cy, 0), (cx + x, cy, 1.0), 0.04)
    # Trees: along the way, then a belt right across.
    for k, (x, y, sc) in enumerate(((-7.6, 12.5, 0.46), (9.2, 9.6, 0.42), (-6.8, 24.5, 0.5), (17.5, 22.5, 0.52), (6.4, 29, 0.46), (-11.5, 4.5, 0.44), (15.5, 7.5, 0.4))):
        tree(x, y, sc, k * 77)
    for k in range(16):
        tree(-52 + k * 7 + rnd.uniform(-2, 2), 58 + rnd.uniform(-4, 8), rnd.uniform(0.5, 0.75), rnd.uniform(0, 360))
    hedge("leaves", -40, 45, 50, 51.5, 0, 1.8, rnd, 160, 0.12)
    backdrop(1.6, 4, 0.16, 1.6, (-26, 270, 56))
    lamp("SUN", (0, 0, 10), 4.6, "#ffcf98", 0.9, (8, 4.6, 5.2))
    camera((-0.4, -3.3, 1.6), (0.9, 14, 1.3), 24, 11, 8, shift=0.06)
    return dict(exposure=0.35, kelvin=6100)


# ---------------------------------------------------------------- the arrival court


def everyday():
    s = begin()
    green()
    rnd = np.random.default_rng(16)
    outside.world(s, SUNSET, 205, 0.55, ground=(0.02, 0.025, 0.03), most=30)
    tiles("court", "#8d8478", 0.9, 0.3, 0.008, rough=0.2, vary=0.16, offset=0.5)
    tiles("cladding", "#c3a585", 1.35, 1.0, 0.008, rough=0.5, vary=0.1)
    tiles("whiteStone", "#ded4c3", 1.2, 0.5, 0.005, rough=0.4, vary=0.05)
    tiles("lobbyFloor", "#d9d0c2", 1.2, 1.2, 0.004, rough=0.1, vein=0.2)
    textured("teakSoffit", "white_oak_veneer", 1.6, tint="#b87a43", rough=(0.6, 0.25), relief=0.1)
    fluted("slats", "walnut_veneer", 1.6, 0.09, value=0.85, rough=(0.5, 0.2))
    plain("bronze", "#2f2923", 0.35, 0.8)
    plain("brass", "#c79a55", 0.25, 1.0)
    plain("plaster", "#e8dfcf", 0.8)
    plain("dark", "#20201f", 0.45)
    plain("white", "#f3f1ec", 0.35)
    plain("red", "#b4362a", 0.4)
    plain("paint", "#efece4", 0.6)
    cloth("cream", "curly_teddy_natural", 0.5, "#efe3cf", 0.5)
    pane("glassWall", "#e6eeee")
    glow("led", "#ffd09a", 34, 9)
    glow("strip", "#ffc07c", 50, 8)
    glow("screen", "#a6ffd6", 6, 3)
    glow("bulb", "#ffdcae", 40, 7)
    glow("roomLit", "#ff9f50", 1.5, 0.5)
    glow("curtainGlow", "#ffbe7d", 1.5, 0.75)
    plain("roomDark", "#1d2530", 0.3)
    W = 13.0
    box("court", -40, 40, -8, 12.5, -0.2, 0, 0)
    # The step up to the doors, and the lobby behind glass.
    box("whiteStone", -W, W, 12.5, 24, -0.2, 0.16, 0.012)
    box("lobbyFloor", -W, W, 15.0, 24, 0.16, 0.165, 0)
    box("plaster", -W, W, 15.0, 24, 4.3, 4.4, 0)
    box("cladding", -W - 9, -W, 14.8, 25, 0, 24, 0.01)
    box("cladding", W, W + 9, 14.8, 25, 0, 24, 0.01)
    box("cladding", -W, W, 14.8, 25, 4.4, 24, 0.01)
    # Above: homes behind stone fins, as on the towers.
    for x in np.arange(-W - 8, W + 8.1, 2.1):
        box("cladding", x - 0.17, x + 0.17, 14.1, 14.82, 4.4, 24, 0.01)
        for z in np.arange(5.6, 23, 3.24):
            lit = rnd.random() < 0.3
            box("roomLit" if lit else "roomDark", x + 0.17, x + 1.93, 14.74, 14.79, z, z + 2.55, 0)
            box("glassWall", x + 0.17, x + 1.93, 14.6, 14.62, z, z + 2.55, 0)
            box("bronze", x + 1.0, x + 1.05, 14.56, 14.66, z, z + 2.55, 0.003)
            box("curtainGlow" if lit else "bronze", x + 0.17, x + 0.62, 14.68, 14.7, z, z + 2.55, 0)
    for z in np.arange(4.9, 24, 3.24):
        box("cladding", -W - 9, W + 9, 14.3, 14.82, z, z + 0.7, 0.01)
    box("slats", -W, W, 23.6, 24, 0.16, 4.3)
    box("cladding", -2.6, 2.6, 23.2, 23.62, 0.16, 4.3, 0.01)
    for x in np.arange(-W, W + 0.1, 2.0):
        box("bronze", x - 0.04, x + 0.04, 14.95, 15.08, 0.16, 4.3, 0.004)
    box("bronze", -W, W, 14.95, 15.08, 2.75, 2.83, 0.004)
    box("glassWall", -W, W, 15.0, 15.02, 0.16, 4.3, 0)
    for x in (-0.12, 0.12):
        rod("brass", (x, 14.9, 0.9), (x, 14.9, 2.0), 0.018)
    # Reception.
    box("whiteStone", -1.9, 1.9, 21.0, 21.8, 0.16, 1.25, 0.02)
    box("strip", -1.8, 1.8, 20.985, 21.0, 0.2, 0.225, 0)
    box("strip", -2.7, 2.7, 23.14, 23.17, 4.1, 4.15, 0)
    for x in (-8.5, -5.5, 5.5, 8.5):
        cushion("cream", x - 1.0, x + 1.0, 19.8, 20.7, 0.3, 0.6, 0.06)
        cushion("cream", x - 1.0, x + 1.0, 20.5, 20.75, 0.5, 0.95, 0.06)
    for r, z in ((1.0, 3.5), (0.66, 3.2)):
        ring("brass", (0, 19.0, z), r, 0.03)
        ring("bulb", (0, 19.0, z - 0.03), r, 0.02)
    for x in np.arange(-11, 11.1, 2.75):
        for y in (17, 21):
            lathe("led", (x, y, 4.285), [(0, 0), (0.06, 0), (0.06, 0.012), (0, 0.012)], 16)
            lamp("SPOT", (x, y, 4.25), 120, "#ffcd94", 0.06, (x, y, 0), 120)
    for x in (-10.6, -3.6, 3.6, 10.6):
        lathe("dark", (x, 16.4, 0.16), [(0, 0), (0.24, 0), (0.3, 0.55), (0.27, 0.55), (0, 0.5)], 40)
        model("pachira_aquatica_01", (x, 16.4, 0.62), x * 30, 1.2, pick="_d")
    # The canopy over the drop-off: a deep roof on stone piers, its timber underside full of light.
    cx0, cx1, cy0, cy1, ch = -7.4, 7.4, 5.4, 14.7, 4.25
    box("bronze", cx0, cx1, cy0, cy1, ch, ch + 0.5, 0.02)
    box("teakSoffit", cx0 + 0.12, cx1 - 0.12, cy0 + 0.12, cy1, ch - 0.02, ch, 0)
    for x in np.arange(cx0 + 0.5, cx1, 0.62):
        box("teakSoffit", x - 0.035, x + 0.035, cy0 + 0.12, cy1, ch - 0.16, ch - 0.02, 0.004)
    for a in ((cx0 + 0.1, cx1 - 0.1, cy0 + 0.06, cy0 + 0.1), ):
        box("strip", *a, ch - 0.03, ch, 0)
    for x in (cx0 + 1.0, cx1 - 1.0):
        for y in (cy0 + 1.0, cy1 - 1.6):
            box("cladding", x - 0.45, x + 0.45, y - 0.45, y + 0.45, 0, ch - 0.02, 0.02)
            box("strip", x - 0.47, x + 0.47, y - 0.47, y - 0.455, 0.06, 0.08, 0)
    for x in np.linspace(cx0 + 1.9, cx1 - 1.9, 5):
        for y in (7.0, 9.4, 11.8):
            lathe("led", (x, y, ch - 0.175), [(0, 0), (0.07, 0), (0.07, 0.015), (0, 0.015)], 20)
            lamp("SPOT", (x, y, ch - 0.2), 230, "#ffc78c", 0.07, (x, y, 0), 115)
    # Left: the guard's cabin and the barrier.
    gx, gy = -8.7, 3.4
    box("cladding", gx - 1.1, gx + 1.1, gy - 1.0, gy + 1.0, 0, 0.95, 0.01)
    box("glassWall", gx - 1.05, gx + 1.05, gy - 0.98, gy - 0.96, 0.95, 2.4, 0)
    box("glassWall", gx + 1.04, gx + 1.06, gy - 0.95, gy + 0.95, 0.95, 2.4, 0)
    box("slats", gx - 1.05, gx + 1.05, gy + 0.9, gy + 1.0, 0.95, 2.4)
    for a in (-1.06, 1.06):
        for b in (-0.97, 0.97):
            box("bronze", gx + a - 0.04, gx + a + 0.04, gy + b - 0.04, gy + b + 0.04, 0.95, 2.4, 0.004)
    box("bronze", gx - 1.5, gx + 1.5, gy - 1.4, gy + 1.4, 2.4, 2.58, 0.01)
    box("strip", gx - 1.44, gx + 1.44, gy - 1.38, gy - 1.35, 2.39, 2.4, 0)
    box("dark", gx - 0.3, gx + 0.25, gy + 0.2, gy + 0.26, 1.15, 1.5, 0.01)
    box("screen", gx - 0.28, gx + 0.23, gy + 0.19, gy + 0.2, 1.17, 1.48, 0)
    lamp("POINT", (gx, gy, 2.2), 45, "#ffd7a4", 0.15)
    box("dark", gx + 1.75, gx + 2.1, gy - 0.65, gy - 0.3, 0, 1.05, 0.03)
    for k in range(13):
        a = gx + 2.0 + k * 0.32
        box("white" if k % 2 else "red", a, a + 0.32, gy - 0.51, gy - 0.44, 0.86, 0.96, 0.004)
    # Right: car park bays with a charger each.
    for k, x in enumerate((8.6, 11.4)):
        lathe("dark", (x, 6.2, 0), [(0.0, 0), (0.24, 0), (0.24, 0.06), (0.0, 0.06)], 40)
        cushion("white", x - 0.2, x + 0.2, 6.08, 6.3, 0.05, 1.55, 0.05)
        box("dark", x - 0.13, x + 0.13, 6.06, 6.085, 1.08, 1.4, 0.01)
        box("screen", x - 0.1, x + 0.1, 6.05, 6.062, 1.2, 1.36, 0)
        ring_ = [(x - 0.2, 6.0, 0.95), (x - 0.34, 5.86, 0.6), (x - 0.3, 5.86, 0.28), (x - 0.12, 5.86, 0.3), (x - 0.02, 5.95, 0.7), (x + 0.02, 6.04, 0.95)]
        tube("dark", ring_, 0.017)
        box("screen", x - 0.2, x + 0.2, 6.066, 6.078, 0.09, 0.12, 0)
        lamp("POINT", (x, 5.6, 1.35), 6, "#9dffd0", 0.1)
    for x in (7.2, 10.0, 12.8):
        box("paint", x - 0.05, x + 0.05, 0.8, 5.6, 0, 0.004, 0)
    # Planting, lit from below.
    for x0, x1, y0, y1 in ((6.9, 13.4, 6.8, 7.7), (-13.5, -7.8, 6.4, 7.6), (-7.0, -6.0, -3, 1.6)):
        box("whiteStone", x0 - 0.12, x1 + 0.12, y0 - 0.12, y1 + 0.12, 0, 0.4, 0.012)
        hedge("leaves", x0, x1, y0, y1, 0.3, 0.95, rnd, 900)
    for k, (x, y, h) in enumerate(((8.4, 7.3, 5.0), (12.2, 7.3, 5.6), (-9.4, 7.0, 5.4), (-12.6, 7.0, 5.0))):
        palm((x, y, 0.4), h, 60 + k, 0.95)
        lamp("SPOT", (x - 0.5, y - 0.9, 0.5), 260, "#ffbd78", 0.05, (x, y, h), 55)
    for k in range(6):
        tree(-34 + k * 13, 40, 0.6, k * 50)
    lamp("SUN", (0, 0, 10), 0.5, "#ffb27a", 3.0, (7, 6, 5))
    backdrop(1.7, -12, 0.1, 0.9)
    camera((4.4, -7.0, 1.7), (-0.6, 12, 1.7), 24, 13, 8, shift=0.09)
    return dict(exposure=0.75, kelvin=5700)


SCENES = {"clubhouse": clubhouse, "wellness": wellness, "outdoors": outdoors, "everyday": everyday}
W = int(opts["size"])
for name in names or SCENES:
    shoot(os.path.join(opts["out"], f"{name}.png"), W, int(W * 0.8), int(opts["samples"]), **SCENES[name]())
    print("rendered", name, flush=True)
