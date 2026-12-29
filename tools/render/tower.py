"""
The two towers as real geometry, in Blender: piers, slabs, recessed balconies with glass rails,
rooms with curtains and lamps behind every window, the crown and the roof gardens. Built to the
developer's render (apps/web/.asset-src/hero/premium.webp): same camera, and every pier, bay and
setback placed from the edges measured in it, so the towers stand exactly where they stood.

    blender -b --factory-startup --python tools/render/tower.py -- [tower-a tower-b]
        [--time day,sunset,night] [--scale 5.5] [--samples 96] [--draft 1] [--parts tower,cards]

Writes tools/render/cache/tower/<tower>-<time>.png (RGBA, the crop named in towers.json;
<tower>-roof / <tower>-grove: the plants on the roof and at the foot, cut out), and
towers.json: the camera, the crops and the towers' solid shapes. The page builds those shapes
again in WebGL and projects the render back onto them, so the camera can really move
(apps/web/src/features/tower/hero). Then run tools/render/publish_tower.py.
"""
import json
import math
import os
import random
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import finish  # noqa: E402
import outside  # noqa: E402

OUT = os.path.join(HERE, "cache", "tower")
os.makedirs(OUT, exist_ok=True)

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
opts = {"time": "day,sunset,night", "scale": "5.5", "samples": "96", "draft": "0", "export": "1", "render": "1", "save": "", "parts": "tower,cards"}
which = []
i = 0
while i < len(argv):
    if argv[i].startswith("--"):
        opts[argv[i][2:]] = argv[i + 1]
        i += 2
    else:
        which.append(argv[i])
        i += 1
which = which or ["tower-a", "tower-b"]
SCALE = float(opts["scale"])

# ---------------------------------------------------------------- the camera of the render

SRC_W, SRC_H = 1122, 1402  # the source render, px
CROP_TOP = 280  # rows of sky the page drops (bake_hero.py): frame y = source y - 280
FOCAL = 1150.0  # px
CX = 561.0
HORIZON = 1090.0  # source row of eye level
EYE = 19.5  # m above the ground the towers stand on
THETA = math.radians(24.5)  # how far the fronts turn away from the camera
STOREY = 3.24

COS, SIN = math.cos(THETA), math.sin(THETA)


class Tower:
    """Local axes: u along the front (right), v into the building, z up from the ground."""

    def __init__(self, name, x_corner, depth, floors, edges):
        self.name = name
        self.floors = floors
        self.Z0 = depth
        self.X0 = (x_corner - CX) / FOCAL * depth
        self.e = edges
        self.rnd = random.Random(name)

    def u(self, x, v=0.0):
        """The u of a vertical edge seen at source column x, on the plane at depth v."""
        k = (x - CX) / FOCAL
        # X0 + u cos - v sin = k (Z0 + u sin + v cos)
        return (k * (self.Z0 + v * COS) - self.X0 + v * SIN) / (COS - k * SIN)

    def v(self, x, u=0.0):
        """The v of a vertical edge seen at column x, on the plane at u (faces turned left)."""
        k = (x - CX) / FOCAL
        return (self.X0 + u * COS - k * (self.Z0 + u * SIN)) / (k * COS + SIN)


# Measured on the render, source px: the vertical edges of each block's parts, left to right.
TOWERS = {
    "tower-a": Tower(
        "tower-a", 383.4, 217.0, 42,
        dict(
            front=dict(recess0=385.4, frame0=390.6, bay1=395.8, post1=421.8, balc=425.2, split=444.6, win2=464.4, balc2=483.2, frame1=493.4, recess1=496.6, pier1=500.6, end=506.4),
            side=368.2,
            left=dict(end=273.0, pier=287.0, frame=290.6, bay1=293.0, post=303.4, bay2=306.8, post2=320.8, bay3=324.2, balc=329.2, wall=355.4),
            leftFar=250.6,
            palms=[(263, 6.4), (287, 5.6), (346, 5.4), (398, 4.4), (468, 6.4), (531, 5.0)],
            right=dict(balc=508.4, split=521.4, pier=536.6, end=546.0),
            rightFloors=40,
        ),
    ),
    "tower-b": Tower(
        "tower-b", 711.8, 235.3, 32,
        dict(
            front=dict(recess0=714.0, frame0=720.0, bay1=724.4, post1=745.0, balc=747.6, split=763.4, win2=779.2, balc2=793.6, frame1=800.6, recess1=803.4, pier1=806.8, end=811.4),
            side=690.6,
            left=dict(end=632.2, pier=637.6, frame=637.8, bay1=639.4, post=648.0, bay2=650.8, post2=661.4, bay3=664.2, balc=666.0, wall=683.4),
            leftFar=606.8,
            palms=[(620, 4.8), (694, 4.8), (755, 7.0), (786, 4.2), (820, 7.2), (850, 5.0)],
            right=dict(balc=813.6, split=823.4, pier=834.8, end=844.6),
            rightFloors=30,
        ),
    ),
}

# ---------------------------------------------------------------- shapes, gathered by material


class Mesh:
    """Quads by material, in one tower's local axes. `web` keeps the solid shapes for the page."""

    def __init__(self):
        self.q = {}
        self.web = []

    def quad(self, mat, a, b, c, d):
        self.q.setdefault(mat, []).append((a, b, c, d))

    def box(self, mat, u0, u1, v0, v1, z0, z1, web=True, faces="flrtbk"):
        if u1 <= u0 or v1 <= v0 or z1 <= z0:
            return
        P = lambda u, v, z: (u, v, z)
        if "f" in faces:
            self.quad(mat, P(u0, v0, z0), P(u1, v0, z0), P(u1, v0, z1), P(u0, v0, z1))
        if "k" in faces:
            self.quad(mat, P(u1, v1, z0), P(u0, v1, z0), P(u0, v1, z1), P(u1, v1, z1))
        if "l" in faces:
            self.quad(mat, P(u0, v1, z0), P(u0, v0, z0), P(u0, v0, z1), P(u0, v1, z1))
        if "r" in faces:
            self.quad(mat, P(u1, v0, z0), P(u1, v1, z0), P(u1, v1, z1), P(u1, v0, z1))
        if "t" in faces:
            self.quad(mat, P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1))
        if "b" in faces:
            self.quad(mat, P(u0, v1, z0), P(u1, v1, z0), P(u1, v0, z0), P(u0, v0, z0))
        if web:
            self.web.append((u0, u1, v0, v1, z0, z1))


CURTAINS = ["curtainA", "curtainB", "curtainC"]
WALLS = ["roomA", "roomB", "roomC", "roomD"]
LIT = ["lit0", "lit1", "lit2", "lit3"]


class Frame:
    """
    A local set of axes on one facade, so a window or balcony is written once and used on the
    fronts and on the faces turned left. s runs along the face, d is depth into the building.
    """

    def __init__(self, m, side=False, at=0.0):
        self.m = m
        self.side = side
        self.at = at

    def box(self, mat, s0, s1, d0, d1, z0, z1, web=True, faces="flrtbk"):
        if not self.side:
            self.m.box(mat, s0, s1, self.at + d0, self.at + d1, z0, z1, web, faces)
        else:
            # The face looks along -u; s runs along v.
            self.m.box(mat, self.at + d0, self.at + d1, s0, s1, z0, z1, web, {"f": "l", "": ""}.get(faces, "flrtbk"))


def room(fr, rnd, s0, s1, d, z0, z1, lit_p, deep=4.2):
    """What is behind a window: a room with a ceiling light, curtains, and a few things in it."""
    wall = rnd.choice(WALLS)
    fr.box(wall, s0, s1, d + deep, d + deep + 0.1, z0, z1, web=False)
    fr.box(wall, s0 - 0.05, s0, d, d + deep, z0, z1, web=False)
    fr.box(wall, s1, s1 + 0.05, d, d + deep, z0, z1, web=False)
    fr.box("roomFloor", s0, s1, d, d + deep, z0 - 0.05, z0, web=False)
    fr.box("roomCeil", s0, s1, d, d + deep, z1, z1 + 0.05, web=False)
    w = s1 - s0
    # The light: most are ceiling panels; how bright is picked per room (lit0 = off).
    r = rnd.random()
    level = rnd.choice(LIT[1:]) if r < lit_p else "lit0"
    fr.box(level, s0 + w * 0.25, s1 - w * 0.25, d + 1.4, d + 2.4, z1 - 0.06, z1 - 0.01, web=False)
    if level != "lit0" and rnd.random() < 0.6:
        s = s0 + w * rnd.uniform(0.2, 0.8)
        fr.box("shade", s - 0.16, s + 0.16, d + 2.4, d + 2.72, z0 + 1.15, z0 + 1.5, web=False)
        fr.box("dark", s - 0.02, s + 0.02, d + 2.54, d + 2.58, z0, z0 + 1.15, web=False)
    # Something low against the back wall, and a picture.
    if rnd.random() < 0.8:
        a = s0 + w * rnd.uniform(0.05, 0.4)
        fr.box(rnd.choice(["wood", "sofa", "dark"]), a, min(s1 - 0.1, a + rnd.uniform(1.0, 2.2)), d + deep - 0.9, d + deep, z0, z0 + rnd.uniform(0.5, 1.0), web=False)
    if rnd.random() < 0.6:
        a = s0 + w * rnd.uniform(0.15, 0.6)
        fr.box(rnd.choice(["dark", "sofa", "wood"]), a, a + 0.8, d + deep - 0.05, d + deep, z0 + 1.3, z0 + 2.1, web=False)
    # Curtains drawn to the sides, folded.
    cur = rnd.choice(CURTAINS)
    for side in (0, 1):
        k = rnd.choice([0.0, 0.12, 0.2, 0.3, 0.45]) * w
        if k < 0.15:
            continue
        n = max(3, int(k / 0.11))
        for j in range(n):
            a = (s0 + k * j / n) if side == 0 else (s1 - k * (j + 1) / n)
            off = 0.05 * (j % 2)
            fr.box(cur, a, a + k / n, d + 0.16 + off, d + 0.2 + off, z0 + 0.02, z1 - 0.02, web=False)


def window(fr, rnd, s0, s1, d, z0, z1, panes, lit_p, sill=0.0, frame="metal", transom=True):
    """Framed glass in an opening, with its room behind. d: how far back the glass sits."""
    t = 0.07
    if sill:
        fr.box("spandrel", s0, s1, d, d + 0.1, z0, z0 + sill)
        z0 += sill
    # One solid shape for the page, but a sheet of glass for every pane: see coated_glass.
    fr.box("glass", s0, s1, d + 0.04, d + 0.05, z0, z1, faces="")
    rows = [z0, z0 + (z1 - z0) * 0.34, z1] if transom else [z0, z1]
    for k in range(panes):
        for a, b in zip(rows, rows[1:]):
            fr.box("glass", s0 + (s1 - s0) * k / panes, s0 + (s1 - s0) * (k + 1) / panes, d + 0.04, d + 0.05, a, b, web=False, faces="f")
    # Frames stand proud of the glass.
    fr.box(frame, s0, s0 + t, d - 0.06, d + 0.05, z0, z1, web=False)
    fr.box(frame, s1 - t, s1, d - 0.06, d + 0.05, z0, z1, web=False)
    fr.box(frame, s0, s1, d - 0.06, d + 0.05, z0, z0 + t, web=False)
    fr.box(frame, s0, s1, d - 0.06, d + 0.05, z1 - t, z1, web=False)
    for k in range(1, panes):
        s = s0 + (s1 - s0) * k / panes
        fr.box(frame, s - t / 2, s + t / 2, d - 0.05, d + 0.05, z0, z1, web=False)
    if transom:
        z = z0 + (z1 - z0) * 0.34
        fr.box(frame, s0, s1, d - 0.04, d + 0.05, z - 0.03, z + 0.03, web=False)
    room(fr, rnd, s0, s1, d + 0.06, z0 - sill, z1, lit_p)


def leafy(m, rnd, u, v, z, r, h, n=60, card="", leaf=0.11):
    """A small bush: leaves scattered in a rounded shape. card: see CARDS."""
    for _ in range(n):
        a = rnd.uniform(0, 2 * math.pi)
        t = rnd.random()
        rr = r * math.sqrt(rnd.random()) * math.sin(math.pi * (0.15 + 0.8 * t)) ** 0.6
        p = np.array([u + rr * math.cos(a), v + rr * math.sin(a), z + h * t])
        s = leaf * rnd.uniform(0.7, 1.4)
        d1 = np.array([rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.4, 0.6)])
        d1 /= np.linalg.norm(d1)
        d2 = np.cross(d1, [rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)])
        d2 /= np.linalg.norm(d2) + 1e-6
        m.quad(card + ("leaf" if rnd.random() < 0.7 else "leafLight"), tuple(p - d1 * s), tuple(p + d2 * s * 0.5), tuple(p + d1 * s), tuple(p - d2 * s * 0.5))


def palm(m, rnd, u, v, z, h, spread=1.0, card=""):
    """A palm: a slightly leaning ringed trunk and arching fronds with leaflets."""
    lean = (rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04))
    seg = 10
    prev = None
    for k in range(seg + 1):
        t = k / seg
        r = 0.17 * (1 - 0.35 * t) + (0.08 if k == 0 else 0)
        c = (u + lean[0] * h * t * t, v + lean[1] * h * t * t, z + h * t)
        ring = [(c[0] + r * math.cos(a), c[1] + r * math.sin(a), c[2]) for a in np.linspace(0, 2 * math.pi, 9)[:-1]]
        if prev:
            for j in range(8):
                m.quad(card + "trunk", prev[j], prev[(j + 1) % 8], ring[(j + 1) % 8], ring[j])
        prev = ring
    top = np.array(c)
    for f in range(20):
        az = f * 2.39996 + rnd.uniform(-0.2, 0.2)
        rise = rnd.uniform(-0.1, 1.15)
        ln = spread * rnd.uniform(1.9, 2.7)
        out = np.array([math.cos(az), math.sin(az), 0])
        side = np.array([-math.sin(az), math.cos(az), 0])
        pts = []
        for k in range(15):
            t = k / 14
            ang = rise - 1.9 * t * t
            step = ln / 14
            pts.append((pts[-1] if pts else top) + (out * math.cos(ang) + np.array([0, 0, math.sin(ang)])) * step)
        for k in range(1, 15):
            t = k / 14
            w = 0.62 * spread * math.sin(math.pi * min(1, 0.12 + 0.86 * t)) ** 0.7
            tang = pts[k] - pts[k - 1]
            for sgn in (-1, 1):
                for sub in (0.0, 0.5):
                    b = pts[k - 1] + tang * sub
                    tip = b + side * sgn * w * 0.86 + tang * 1.6 + np.array([0, 0, -w * 0.45])
                    m.quad(card + "palmLeaf", tuple(b), tuple(b + tang * 0.42), tuple(tip + tang * 0.1), tuple(tip))


def balcony(fr, m, rnd, s0, s1, z, h, lit_p, depth=1.9, split=None, project=0.45, doors=4, rail="glassRail", web_rail=True):
    """A recessed balcony one storey high, its slab running a little proud of the face."""
    slab = 0.3
    # Slab, a downstand edge, and its warm soffit (the underside of the slab above).
    fr.box("stone", s0, s1, -project, depth, z, z + slab)
    fr.box("stone", s0, s1, -project - 0.05, -project + 0.12, z - 0.16, z + slab + 0.04)
    top = z + h
    fr.box("soffit", s0, s1, -project + 0.14, depth, top - 0.05, top - 0.02, web=False)
    # Downlights.
    parts = [(s0, s1)] if split is None else [(s0, split), (split, s1)]
    for a, b in parts:
        on = rnd.random() < 0.75
        fr.box("downlight" if on else "downlightOff", (a + b) / 2 - 0.12, (a + b) / 2 + 0.12, 0.65, 0.89, top - 0.08, top - 0.06, web=False)
    # Back wall: sliding doors across most of it.
    if split is not None:
        fr.box("stone", split - 0.11, split + 0.11, 0.1, depth, z + slab, top)
    for a, b in parts:
        window(fr, rnd, a + 0.12, b - 0.12, depth, z + slab, top - 0.02, max(2, doors // len(parts)), lit_p, transom=False)
        fr.box("cream", a, a + 0.12, depth - 0.02, depth + 0.1, z + slab, top)
        fr.box("cream", b - 0.12, b, depth - 0.02, depth + 0.1, z + slab, top)
    # Rail: glass panels between slim posts, with a handrail.
    r0, r1 = z + slab, z + slab + 1.1
    fr.box(rail, s0 + 0.04, s1 - 0.04, -project + 0.05, -project + 0.065, r0 + 0.06, r1, web=web_rail, faces="f")
    fr.box("rail", s0, s1, -project + 0.02, -project + 0.1, r1, r1 + 0.05, web=False)
    n = max(2, int(round((s1 - s0) / 1.35)))
    for k in range(n + 1):
        s = s0 + (s1 - s0) * k / n
        fr.box("rail", s - 0.02, s + 0.02, -project + 0.03, -project + 0.09, r0, r1, web=False)
    # A chair, a table, a planter: lived in.
    for a, b in parts:
        if rnd.random() < 0.7:
            s = rnd.uniform(a + 0.4, b - 0.9)
            c = rnd.choice(["wood", "sofa", "cream"])
            d = rnd.uniform(0.5, 1.1)
            fr.box(c, s, s + 0.6, d, d + 0.6, r0 + 0.38, r0 + 0.46, web=False)
            fr.box(c, s, s + 0.6, d + 0.54, d + 0.6, r0 + 0.38, r0 + 0.95, web=False)
            for ds in (0.02, 0.54):
                for dd in (0.02, 0.54):
                    fr.box("dark", s + ds, s + ds + 0.04, d + dd, d + dd + 0.04, r0, r0 + 0.38, web=False)
        if rnd.random() < 0.45 and not fr.side:
            s = rnd.choice([a + 0.35, b - 0.35])
            d = 0.1
            fr.box("pot", s - 0.2, s + 0.2, d - 0.2, d + 0.2, r0, r0 + 0.42, web=False)
            leafy(m, rnd, s, fr.at + d, r0 + 0.42, 0.38, rnd.uniform(0.6, 1.1), 90)


# ---------------------------------------------------------------- a tower


def build(t):
    m = Mesh()
    rnd = t.rnd
    h = STOREY
    H = t.floors * h
    e = t.e
    F = {k: t.u(x) for k, x in e["front"].items()}
    W = F["end"]
    vL = t.v(e["side"])  # how far the left block is set back
    L = {k: t.u(x, vL) for k, x in e["left"].items()}
    uL = L["end"]
    vFar = t.v(e["leftFar"], uL)
    vR = 1.1
    R = {k: t.u(x, vR) for k, x in e["right"].items()}
    HR = e["rightFloors"] * h
    D = 24.0
    print(f"{t.name}: front {W:.1f} m, left block {-uL:.1f} m set back {vL:.1f} m, right to {R['end']:.1f} m, side {vFar - vL:.1f} m deep, {H:.0f} m of floors")
    # The page animates between floors and needs their heights.
    fr = Frame(m)
    low = -9.0  # the towers run on below ground level, behind the trees

    # ---- front block: a stone corner, a dark reveal, then a stone portal framing the bays
    f0, f1 = F["frame0"], F["frame1"]
    b0, b1 = F["bay1"], F["frame1"]
    crown = 9.4
    m.box("stone", 0.6, F["recess0"], 0, vL + 0.5, low, H + 0.2)
    m.box("stone", 0.0, 0.62, 0, 0.5, low, H + 0.2)
    m.box("stone", F["pier1"], W, 0, D, low, H + 0.2)
    m.box("reveal", F["recess0"], f0, 1.3, 1.4, low, H + 0.2)
    m.box("reveal", F["recess1"], F["pier1"], 1.3, 1.4, low, H + 0.2)
    m.box("stone", f0, b0, -0.25, 2.2, low, H + 0.35)
    m.box("stone", f1, F["recess1"], -0.25, 2.2, low, H + 0.35)
    m.box("stone", f0, F["recess1"], -0.25, 2.2, H - 0.15, H + 0.55)
    # Side of the front block: stone with a slot of small windows, up to the left block.
    vs0, vs1 = vL * 0.52, vL * 0.68
    m.box("reveal", 0.5, 0.62, vs0, vs1, low, H)
    sf = Frame(m, side=True, at=0.0)
    for v0, v1 in ((0.02, vs0), (vs1, vL + 3.2)):
        m.box("stone", -0.12, 0.62, v0, v1, low, H + 0.2)
    for n in range(1, t.floors + 1):
        z = (n - 1) * h
        # The reveals: a dark slab line each floor.
        for a, b in ((F["recess0"], f0), (F["recess1"], F["pier1"])):
            m.box("metal", a, b, 0.55, 1.35, z, z + 0.22)
        fr.box("metal", F["recess0"], f0, 0.56, 0.6, z + 0.22, z + 1.2, web=False)
        # Bay 1: a room's window, stone slab band below.
        m.box("stone", b0, F["post1"], -0.12, 0.6, z - 0.14, z + 0.34)
        window(fr, rnd, b0, F["post1"], 0.28, z + 0.34, z + h - 0.14, 4, 0.34, sill=0.34)
        m.box("stone", F["post1"], F["balc"], -0.28, 2.0, z, z + h)
        # The living room's balcony.
        balcony(fr, m, rnd, F["balc"], F["win2"], z, h, 0.62, split=F["split"], project=0.55)
        # Bay 2: a full-height window.
        m.box("stone", F["win2"], F["balc2"], -0.12, 0.7, z - 0.14, z + 0.32)
        window(fr, rnd, F["win2"] + 0.1, F["balc2"], 0.3, z + 0.32, z + h - 0.14, 4, 0.34, sill=0.3)
        # The corner balcony.
        balcony(fr, m, rnd, F["balc2"], f1, z, h, 0.4, project=0.3, doors=2, depth=1.5)
        # Slot windows on the side.
        window(sf, rnd, vs0 + 0.05, vs1 - 0.05, 0.22, z + 0.9, z + 2.6, 1, 0.5, transom=False)
        sf.box("metal", vs0, vs1, 0.1, 0.5, z - 0.1, z + 0.9)
        sf.box("metal", vs0, vs1, 0.1, 0.5, z + 2.6, z + h - 0.1)

    # ---- the crown: a double-height portal with fins, a sky lounge behind
    zc = H + 0.55
    zt = H + crown
    m.box("stone", 0.5, 2.0, -0.35, vL + 3.2, H + 0.2, zt)
    cv0, cv1 = vL * 0.22, vL * 0.62
    for a, b, c, d in ((-0.35, cv0, H + 0.2, zt), (cv1, vL + 3.2, H + 0.2, zt), (cv0, cv1, H + 0.2, H + 1.6), (cv0, cv1, zt - 1.6, zt)):
        m.box("stone", -0.1, 0.52, a, b, c, d)
    m.box("stone", W - 1.5, W + 0.1, -0.35, D, H + 0.2, zt)
    m.box("stone", 2.0, W - 1.5, -0.35, 3.4, zt - 1.25, zt)
    m.box("stone", 2.0, W - 1.5, -0.35, 3.0, H + 0.2, H + 1.0)
    m.box("soffit", 2.0, W - 1.5, 0.0, 3.0, zt - 1.3, zt - 1.25, web=False)
    m.box("stone", 0, W, 3.4, D, zt - 1.0, zt - 0.3)
    bays = 7
    for k in range(1, bays):
        u = 2.0 + (W - 3.5) * k / bays
        m.box("stone", u - 0.17, u + 0.17, -0.1, 1.9, H + 1.0, zt - 1.25)
    for k in range(bays):
        a = 2.0 + (W - 3.5) * k / bays
        b = 2.0 + (W - 3.5) * (k + 1) / bays
        window(fr, rnd, a, b, 2.2, H + 1.0, zt - 1.25, 3, 0.85, transom=True)
        fr.box("glassRail", a + 0.2, b - 0.2, 0.05, 0.065, H + 1.0, H + 2.2, faces="f")
        fr.box("rail", a + 0.17, b - 0.17, 0.02, 0.1, H + 2.2, H + 2.25, web=False)
        fr.box("ledWarm", a + 0.25, b - 0.25, 2.0, 2.05, zt - 1.36, zt - 1.31, web=False)
    # Side of the crown: tall glazing let into the stone.
    window(Frame(m, side=True, at=-0.1), rnd, cv0, cv1, 0.3, H + 1.6, zt - 1.6, 3, 0.8, transom=True)

    # ---- left block, set back: stone corner, window bays, a balcony, a dark return by the front block
    lf = Frame(m, at=vL)
    HL = H
    m.box("stone", uL, L["pier"], vL - 0.1, vL + 2.4, low, HL + 1.5)
    if L["frame"] - L["pier"] > 0.3:
        m.box("reveal", L["pier"], L["frame"], vL + 1.0, vL + 1.1, low, HL + 0.3)
    m.box("stoneDark", L["frame"], L["bay1"], vL - 0.05, vL + 1.4, low, HL + 0.3)
    m.box("reveal", L["wall"], 0.0, vL + 2.6, vL + 2.7, low, HL + 0.3)
    # Parapet with a slim cornice.
    m.box("stoneDark", L["pier"], 0.0, vL - 0.1, vL + 0.5, HL - 0.1, HL + 1.3)
    m.box("stone", uL - 0.1, 0.0, vL - 0.25, vL + 0.7, HL + 1.3, HL + 1.55)
    m.box("stone", uL - 0.1, uL + 0.5, vL, vFar, HL + 0.9, HL + 1.55)
    m.box("stoneDark", uL + 0.3, 0.0, vL + 0.5, vFar, HL - 0.2, HL + 0.1)
    blank = t.name == "tower-b"
    for n in range(1, t.floors + 1):
        z = (n - 1) * h
        # Band of darker cladding across the window bays, stone slab line on it.
        m.box("stoneDark", L["bay1"], L["balc"], vL + 0.02, vL + 0.7, z - 0.2, z + 0.4)
        m.box("stoneDark", L["post"], L["bay2"], vL + 0.05, vL + 0.7, z + 0.4, z + h - 0.2)
        m.box("stoneDark", L["post2"], L["bay3"], vL + 0.05, vL + 0.7, z + 0.4, z + h - 0.2)
        window(lf, rnd, L["bay1"], L["post"], 0.3, z + 0.4, z + h - 0.2, 2, 0.3)
        window(lf, rnd, L["bay2"], L["post2"], 0.3, z + 0.4, z + h - 0.2, 3, 0.3)
        if L["balc"] - L["bay3"] > 0.5:
            window(lf, rnd, L["bay3"], L["balc"] - 0.1, 0.3, z + 0.4, z + h - 0.2, 1, 0.3)
        balcony(lf, m, rnd, L["balc"], L["wall"], z, h, 0.6, project=0.9 if not blank else 0.2, doors=4, depth=1.7)
        # The return beside the front block: a small window and a dark slab line.
        m.box("metal", L["wall"], -0.02, vL + 1.2, vL + 2.65, z - 0.08, z + 0.22)
        window(lf, rnd, L["wall"] + 0.5, L["wall"] + 1.6, 2.5, z + 0.9, z + 2.5, 1, 0.35, transom=False)

    # Left block's side, facing left.
    ls = Frame(m, side=True, at=uL)
    if blank:
        # Solid stone with two dark slots.
        dv = vFar - vL
        cuts = [(0.36, 0.44), (0.52, 0.6)]
        at = 0.0
        for a, b in cuts + [(1.0, 1.0)]:
            m.box("stone", uL - 0.02, uL + 0.5, vL + dv * at, vL + dv * a, low, HL + 1.5)
            if b > a:
                m.box("reveal", uL + 0.42, uL + 0.5, vL + dv * a, vL + dv * b, low, HL + 0.8)
                for n in range(1, t.floors + 1):
                    z = (n - 1) * h
                    window(ls, rnd, vL + dv * a + 0.1, vL + dv * b - 0.1, 0.3, z + 0.5, z + 2.7, 1, 0.3, transom=False)
            at = b
    else:
        # Stacked balconies between the corner pier and a far pier.
        a, b = vL + 2.4, vFar - 2.2
        m.box("stone", uL - 0.1, uL + 0.6, b, vFar, low, HL + 1.5)
        m.box("stoneDark", uL + 1.5, uL + 1.6, a, b, low, HL + 0.8)
        for n in range(1, t.floors + 1):
            z = (n - 1) * h
            mid = a + (b - a) * 0.42
            balcony(ls, m, rnd, a, mid, z, h, 0.6, project=1.1, depth=1.4, doors=3)
            m.box("stoneDark", uL, uL + 0.6, mid, mid + 0.5, z - 0.2, z + h)
            m.box("stoneDark", uL, uL + 0.7, mid + 0.5, b, z - 0.2, z + 0.5)
            window(ls, rnd, mid + 0.5, b, 0.3, z + 0.5, z + h - 0.2, 4, 0.35)

    # ---- right block, a little lower
    rf = Frame(m, at=vR)
    m.box("stone", R["pier"], R["end"], vR - 0.35, vR + 14, low, HR + 1.4)
    m.box("stone", W, R["pier"], vR - 0.35, vR + 3.0, HR + 0.1, HR + 1.4)
    m.box("reveal", W, R["balc"], vR + 0.7, vR + 0.8, low, HR + 0.2)
    m.box("stoneDark", W, R["end"], vR + 3.0, vR + 14, HR + 0.1, HR + 0.6)
    for n in range(1, e["rightFloors"] + 1):
        z = (n - 1) * h
        balcony(rf, m, rnd, R["balc"], R["pier"], z, h, 0.45, split=R["split"], project=0.2, doors=4, depth=1.5)

    # ---- roofs: the lift overrun, and gardens
    m.box("coreGrey", -5.2, 1.5, vL + 3.0, vL + 12, HL, HL + 8.4)
    m.box("metal", -5.3, 1.6, vL + 2.9, vL + 12.1, HL + 8.4, HL + 8.7)
    if not blank:
        for k in range(7):
            u = uL + 1.6 + (-uL - 5.5) * k / 6 + rnd.uniform(-0.4, 0.4)
            palm(m, rnd, u, vL + rnd.uniform(1.4, 3.2), HL + 0.4, rnd.uniform(2.0, 4.4), 0.95, card="roof|")
        for k in range(16):
            u = uL + 0.9 + (-uL - 3.0) * k / 15
            leafy(m, rnd, u, vL + 1.0 + rnd.uniform(0, 0.6), HL + 1.0, 0.75, rnd.uniform(0.8, 1.5), 160, card="roof|")
    else:
        for k in range(9):
            leafy(m, rnd, uL + 2 + (-uL - 5) * k / 8, vL + 1.1, HL + 0.9, 0.7, rnd.uniform(0.7, 1.3), 140, card="roof|")
    # Below the first floor: the lobby, glass between the piers, mostly behind the trees.
    for a, b, v in ((f0, F["recess1"], 1.6), (uL + 0.4, 0.0, vL + 1.0), (W, R["pier"], vR + 1.0)):
        m.box("stone", a, b, v - 1.6, v + 1.0, -0.7, 0.0)
        m.box("litLobby", a, b, v + 0.1, v + 0.2, low, -0.7)
        n = max(2, int((b - a) / 2.4))
        for k in range(n + 1):
            u = a + (b - a) * k / n
            m.box("stone", u - 0.14, u + 0.14, v - 0.5, v + 0.1, low, -0.7, web=False)
    # ---- the garden at the foot: palms where the source has them, and shrubs between
    for x, tall in e["palms"]:
        v = rnd.uniform(-11, -8)
        palm(m, rnd, t.u(x, v), v, -1.6, tall + 1.6, 1.25, card="grove|")
        m.box("grove|uplight", t.u(x, v) + 0.7, t.u(x, v) + 1.0, v - 1.0, v - 0.7, -1.0, -0.98, web=False)
    x = e["leftFar"] - 8
    while x < e["right"]["end"] + 6:
        v = rnd.uniform(-10.5, -7.5)
        leafy(m, rnd, t.u(x, v), v, -2.0, rnd.uniform(1.1, 1.9), rnd.uniform(2.6, 4.8), 900, card="grove|", leaf=0.15)
        x += rnd.uniform(5, 9)
    t.vCard = {"roof": vL + 1.8, "grove": -9.3}
    t.H = H
    t.HR = HR
    t.crown = zt
    return m


# ---------------------------------------------------------------- materials

LIGHTS = {}  # material name -> emission node, set by the time of day


def principled(name, color, rough=0.6, metal=0.0, **kw):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = outside_srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for k, v in kw.items():
        b.inputs[k].default_value = v
    return mat


def outside_srgb(h):
    h = h.lstrip("#")
    c = [int(h[k : k + 2], 16) / 255 for k in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


PANEL = 1.35  # m, the width of a cladding panel


def stone(name, color, joints=True, rough=0.62, var=0.1, panels=0.0):
    """Stone cladding: broad tonal drift, fine grain, and panel joints at every floor. panels: how
    far one panel's tone may be from the next, as cut stone's always is."""
    mat = principled(name, color, rough)
    nt = mat.node_tree
    N = nt.nodes.new
    b = nt.nodes["Principled BSDF"]
    tc = N("ShaderNodeTexCoord").outputs["Object"]
    big = N("ShaderNodeTexNoise")
    big.inputs["Scale"].default_value = 0.35
    big.inputs["Detail"].default_value = 5
    fine = N("ShaderNodeTexNoise")
    fine.inputs["Scale"].default_value = 9
    fine.inputs["Detail"].default_value = 8
    for x in (big, fine):
        nt.links.new(tc, x.inputs["Vector"])
    # Streaks: long vertical weathering, very faint.
    mp = N("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (2.2, 2.2, 0.05)
    nt.links.new(tc, mp.inputs["Vector"])
    st = N("ShaderNodeTexNoise")
    st.inputs["Scale"].default_value = 1.0
    nt.links.new(mp.outputs[0], st.inputs["Vector"])

    def math_(op, a, c):
        n = N("ShaderNodeMath")
        n.operation = op
        for k, v in enumerate((a, c)):
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                nt.links.new(v, n.inputs[k])
        return n.outputs[0]

    s = math_("ADD", math_("MULTIPLY", big.outputs[0], var * 1.2), math_("MULTIPLY", fine.outputs[0], var))
    s = math_("ADD", s, math_("MULTIPLY", st.outputs[0], var * 0.9))
    value = math_("ADD", s, 1.0 - var * 1.55)
    if joints:
        sep = N("ShaderNodeSeparateXYZ")
        nt.links.new(tc, sep.inputs[0])
        f = math_("FRACT", math_("DIVIDE", math_("ADD", sep.outputs[2], 100 * STOREY - 0.1), STOREY / 2), 0)
        line = math_("LESS_THAN", f, 0.018)
        value = math_("SUBTRACT", value, math_("MULTIPLY", line, 0.4))
    if panels:
        # Which panel this is. (The offsets keep faces that lie on a round number off the edge
        # between two cells.)
        sp = N("ShaderNodeSeparateXYZ")
        nt.links.new(tc, sp.inputs[0])
        across = [math_("DIVIDE", math_("ADD", sp.outputs[k], 100 * PANEL + o), PANEL) for k, o in ((0, 0.37), (1, 0.613))]
        up = math_("DIVIDE", math_("ADD", sp.outputs[2], 100 * STOREY - 0.1), STOREY / 2)
        cell = N("ShaderNodeCombineXYZ")
        for k, v in enumerate((*across, up)):
            nt.links.new(math_("FLOOR", v, 0), cell.inputs[k])
        wn = N("ShaderNodeTexWhiteNoise")
        wn.noise_dimensions = "3D"
        nt.links.new(cell.outputs[0], wn.inputs["Vector"])
        value = math_("ADD", value, math_("MULTIPLY", math_("SUBTRACT", wn.outputs["Value"], 0.5), panels))
        # The upright joints, on faces that look along the other axis.
        nm = N("ShaderNodeSeparateXYZ")
        nt.links.new(N("ShaderNodeTexCoord").outputs["Normal"], nm.inputs[0])
        for k in (0, 1):
            faces = math_("GREATER_THAN", math_("ABSOLUTE", nm.outputs[1 - k], 0), 0.7)
            seam = math_("LESS_THAN", math_("FRACT", across[k], 0), 0.02)
            value = math_("SUBTRACT", value, math_("MULTIPLY", math_("MULTIPLY", seam, faces), 0.25))
    mx = N("ShaderNodeMix")
    mx.data_type = "RGBA"
    mx.blend_type = "MULTIPLY"
    mx.inputs[0].default_value = 1.0
    mx.inputs[6].default_value = outside_srgb(color)
    nt.links.new(value, mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    bp = N("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.12
    bp.inputs["Distance"].default_value = 0.02
    nt.links.new(fine.outputs[0], bp.inputs["Height"])
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return mat


def coated_glass(name, tint, ior, extra=0.0, rough=0.0, tilt=0.0):
    """Facade glass: clear with a tint, mirror-like at a glance (no refraction, so no noise).
    tilt: how far a pane may lean out of true, degrees. No facade's panes are quite in line, so
    each holds its own piece of the sky; that is what makes a tower look real."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    out = N("ShaderNodeOutputMaterial")
    tr = N("ShaderNodeBsdfTransparent")
    tr.inputs[0].default_value = outside_srgb(tint)
    gl = N("ShaderNodeBsdfGlossy")
    gl.inputs["Color"].default_value = (0.92, 0.96, 1.0, 1)
    gl.inputs["Roughness"].default_value = rough
    # Panes are never perfectly flat: each reflects the sky a little differently.
    tc = N("ShaderNodeTexCoord").outputs["Object"]
    nz = N("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 0.8
    nt.links.new(tc, nz.inputs["Vector"])
    bp = N("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.05
    bp.inputs["Distance"].default_value = 0.15
    nt.links.new(nz.outputs[0], bp.inputs["Height"])
    nt.links.new(bp.outputs[0], gl.inputs["Normal"])
    if tilt:
        geo = N("ShaderNodeNewGeometry")
        wn = N("ShaderNodeTexWhiteNoise")
        wn.noise_dimensions = "1D"
        nt.links.new(geo.outputs["Random Per Island"], wn.inputs["W"])
        lean = N("ShaderNodeVectorMath")
        lean.operation = "MULTIPLY_ADD"
        k = 2 * math.radians(tilt)
        lean.inputs[1].default_value = (k, k, k)
        lean.inputs[2].default_value = (-k / 2, -k / 2, -k / 2)
        nt.links.new(wn.outputs["Color"], lean.inputs[0])
        ad2 = N("ShaderNodeVectorMath")
        nt.links.new(geo.outputs["Normal"], ad2.inputs[0])
        nt.links.new(lean.outputs[0], ad2.inputs[1])
        unit = N("ShaderNodeVectorMath")
        unit.operation = "NORMALIZE"
        nt.links.new(ad2.outputs[0], unit.inputs[0])
        nt.links.new(unit.outputs[0], bp.inputs["Normal"])
    fr = N("ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = ior
    ad = N("ShaderNodeMath")
    ad.operation = "ADD"
    ad.use_clamp = True
    ad.inputs[1].default_value = extra
    nt.links.new(fr.outputs[0], ad.inputs[0])
    mx = N("ShaderNodeMixShader")
    nt.links.new(ad.outputs[0], mx.inputs[0])
    nt.links.new(tr.outputs[0], mx.inputs[1])
    nt.links.new(gl.outputs[0], mx.inputs[2])
    # Light passes straight through, so rooms and balconies light up without fireflies.
    lp = N("ShaderNodeLightPath")
    tr2 = N("ShaderNodeBsdfTransparent")
    tr2.inputs[0].default_value = (0.85, 0.9, 0.92, 1)
    m2 = N("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Shadow Ray"], m2.inputs[0])
    nt.links.new(mx.outputs[0], m2.inputs[1])
    nt.links.new(tr2.outputs[0], m2.inputs[2])
    nt.links.new(m2.outputs[0], out.inputs["Surface"])
    return mat


def emitter(name, color, seen=1.0):
    """A lamp. seen: how bright it looks itself, against the light it gives (a lamp in plain view
    would bleach to white; what it lights is what should glow)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs[0].default_value = outside_srgb(color)
    lp = nt.nodes.new("ShaderNodeLightPath")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 1.0
    mr.inputs["To Max"].default_value = seen
    nt.links.new(lp.outputs["Is Camera Ray"], mr.inputs["Value"])
    mu = nt.nodes.new("ShaderNodeMath")
    mu.operation = "MULTIPLY"
    nt.links.new(mr.outputs[0], mu.inputs[0])
    nt.links.new(mu.outputs[0], em.inputs[1])
    nt.links.new(em.outputs[0], out.inputs[0])
    LIGHTS[name] = mu
    return mat


def leafs(name, color):
    mat = principled(name, color, 0.5)
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Transmission Weight"].default_value = 0.0
    b.inputs["Subsurface Weight"].default_value = 0.0
    return mat


def materials():
    M = {}
    M["stone"] = stone("stone", "#bd9f80", panels=0.2)
    M["stoneDark"] = stone("stoneDark", "#4b4744", joints=False, var=0.07)
    M["coreGrey"] = stone("coreGrey", "#8b8b8c", joints=False, var=0.06)
    M["spandrel"] = principled("spandrel", "#4f5458", 0.25, 0.3)
    M["reveal"] = principled("reveal", "#2c2a2a", 0.45, 0.2)
    M["metal"] = principled("metal", "#3a3734", 0.38, 0.6)
    M["rail"] = principled("rail", "#b9b4ab", 0.3, 0.9)
    M["soffit"] = principled("soffit", "#d9b98a", 0.55)
    M["cream"] = principled("cream", "#e4d5bd", 0.6)
    M["glass"] = coated_glass("glass", "#a4b9c4", 1.9, 0.15, tilt=1.1)
    M["glassRail"] = coated_glass("glassRail", "#d3e2e4", 1.55, 0.05)
    for k, c in zip(WALLS, ("#e8dcc8", "#d9cdbb", "#cfd2cf", "#e2cfae")):
        M[k] = principled(k, c, 0.8)
    M["roomCeil"] = principled("roomCeil", "#f0ebe1", 0.9)
    M["roomFloor"] = principled("roomFloor", "#a98f70", 0.4)
    for k, c in zip(CURTAINS, ("#e9e0d0", "#cfc2ad", "#b9b3a8")):
        M[k] = principled(k, c, 0.9)
    M["wood"] = principled("wood", "#6e4a30", 0.45)
    M["sofa"] = principled("sofa", "#8d8f8a", 0.9)
    M["dark"] = principled("dark", "#23211f", 0.5)
    M["pot"] = principled("pot", "#d8d0c2", 0.7)
    M["trunk"] = principled("trunk", "#7a6248", 0.9)
    M["leaf"] = leafs("leaf", "#425e27")
    M["leafLight"] = leafs("leafLight", "#6d8538")
    M["palmLeaf"] = leafs("palmLeaf", "#4b672c")
    M["lit0"] = emitter("lit0", "#ffd9a8")
    M["lit1"] = emitter("lit1", "#ffa04c", 0.16)
    M["lit2"] = emitter("lit2", "#ffb061", 0.12)
    M["lit3"] = emitter("lit3", "#ffc98e", 0.16)
    M["shade"] = emitter("shade", "#ffa24c", 0.3)
    M["downlight"] = emitter("downlight", "#ff9a40", 0.05)
    M["downlightOff"] = principled("downlightOff", "#efe6d6", 0.4)
    M["litLobby"] = emitter("litLobby", "#ffb060", 0.3)
    M["uplight"] = emitter("uplight", "#ffb765", 0.0)
    M["ledWarm"] = emitter("ledWarm", "#ffa04a")
    weather(M)
    return M


def weather(M):
    """
    The same finish as the rooms (finish.py), at a building's scale: stone that drifts in tone
    and polish, shade gathered under slabs and in corners, light coming through curtains and
    leaves, and metal and glass that brighten the flatter you look along them.
    """
    for k in ("stone", "stoneDark", "coreGrey"):
        finish.smudge(M[k], 0.07, 0.5)
        finish.occlude(M[k], 0.42, 0.7)
    finish.drift(M["stone"], 0.07, 0.09, (1, 1, 0.3))
    for k in ("cream", "soffit", "spandrel", "reveal"):
        finish.drift(M[k], 0.06, 0.4)
        finish.occlude(M[k], 0.4, 0.5)
    finish.polish(M["spandrel"], 0.5, 0.06)
    finish.polish(M["stoneDark"], 0.45, 0.22)
    for k in ("metal", "rail"):
        finish.smudge(M[k], 0.06, 2.0)
        finish.polish(M[k], 0.35, 0.12)
    for k in CURTAINS:
        finish.through(M[k], 0.4, (1.0, 0.93, 0.82, 1.0))
    for k in ("leaf", "leafLight", "palmLeaf"):
        finish.drift(M[k], 0.25, 0.8)
        finish.through(M[k], 0.38, (1.0, 1.0, 0.65, 1.0))


# How bright each kind of light burns, by time of day.
POWER = {
    "day": dict(lit0=0, lit1=1.2, lit2=2.0, lit3=1.6, shade=1.5, downlight=3.0, ledWarm=1.0, litLobby=0.4, uplight=0),
    "sunset": dict(lit0=0, lit1=8.0, lit2=13.0, lit3=9.0, shade=8.0, downlight=230.0, ledWarm=16.0, litLobby=2.2, uplight=260),
    "night": dict(lit0=0, lit1=4.5, lit2=7.5, lit3=5.0, shade=3.0, downlight=120.0, ledWarm=6.0, litLobby=0.7, uplight=75),
}


# What the clouds behind the camera shine with (see clouds), linear.
CLOUDS = {"day": (2.0, 2.0, 2.05), "sunset": (2.7, 1.5, 1.12), "night": (0.085, 0.06, 0.075)}


def clouds(scene, color, cover=0.5, turn=0.0):
    """Clouds that only reflections see: the sky behind the camera, which the windows mirror, is
    not empty. color: their light, linear."""
    nt = scene.world.node_tree
    N = nt.nodes.new
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    d = N("ShaderNodeTexCoord").outputs["Generated"]
    sep = N("ShaderNodeSeparateXYZ")
    nt.links.new(d, sep.inputs[0])
    # A flat layer overhead, so they draw together towards the horizon.
    far = finish.calc(nt, "ADD", finish.calc(nt, "MAXIMUM", sep.outputs[2], 0.0), 0.16)
    sheet = N("ShaderNodeCombineXYZ")
    nt.links.new(finish.calc(nt, "DIVIDE", sep.outputs[0], far), sheet.inputs[0])
    nt.links.new(finish.calc(nt, "DIVIDE", sep.outputs[1], far), sheet.inputs[1])
    mp = N("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(turn))
    mp.inputs["Scale"].default_value = (0.9, 1.3, 1.0)
    nt.links.new(sheet.outputs[0], mp.inputs["Vector"])
    nz = N("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1.15
    nz.inputs["Detail"].default_value = 4
    nz.inputs["Roughness"].default_value = 0.5
    nz.inputs["Distortion"].default_value = 0.35
    nt.links.new(mp.outputs[0], nz.inputs["Vector"])
    mask = finish.ranged(nt, nz.outputs[0], 0.66 - 0.3 * cover, 0.86 - 0.3 * cover, 0.0, 0.92)
    mask = finish.calc(nt, "MULTIPLY", mask, finish.ranged(nt, sep.outputs[2], 0.0, 0.10, 0.0, 1.0))
    mask = finish.calc(nt, "MULTIPLY", mask, N("ShaderNodeLightPath").outputs["Is Glossy Ray"])
    nt.links.new(finish.blend(nt, finish.source(nt, bg.inputs["Color"]), tuple(color) + (1.0,), mask), bg.inputs["Color"])


def lighting(scene, time, sun):
    """The sky and the sun. Bearings are measured from the way the camera looks, clockwise."""
    for k, em in LIGHTS.items():
        em.inputs[1].default_value = POWER[time][k]

    def aim(bearing, elev, power, color, size):
        b, e = math.radians(bearing), math.radians(elev)
        # A sun lamp shines along its own -z.
        sun.rotation_euler = (math.radians(90 - elev), 0, math.radians(180) - b)
        sun.data.energy = power
        sun.data.color = color
        sun.data.angle = math.radians(size)

    if time == "day":
        outside.world(scene, outside.DAY, 142.0 - 25.0, 0.95, (0.10, 0.12, 0.08))
        clouds(scene, CLOUDS["day"], 0.5, 20)
        aim(112, 42, 8.5, (1.0, 0.91, 0.79), 1.1)
        scene.view_settings.exposure = 0.12
    elif time == "sunset":
        outside.world(scene, "qwantani_sunset_puresky_4k.hdr", 129.0, 0.5, (0.03, 0.035, 0.022))
        clouds(scene, CLOUDS["sunset"], 0.55, 20)
        aim(99, 11, 2.6, (1.0, 0.64, 0.38), 1.8)
        scene.view_settings.exposure = 0.75
    else:
        w = bpy.data.worlds.new("night")
        scene.world = w
        w.use_nodes = True
        nt = w.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputWorld")
        bg = nt.nodes.new("ShaderNodeBackground")
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        cr = nt.nodes.new("ShaderNodeValToRGB")
        r = cr.color_ramp
        r.elements[0].position = 0.46
        r.elements[0].color = (0.004, 0.005, 0.008, 1)
        r.elements[1].position = 1.0
        r.elements[1].color = (0.010, 0.020, 0.060, 1)
        mid = r.elements.new(0.52)
        mid.color = (0.085, 0.062, 0.075, 1)
        mid2 = r.elements.new(0.66)
        mid2.color = (0.022, 0.034, 0.085, 1)
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value = -1
        nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
        nt.links.new(mr.outputs[0], cr.inputs[0])
        nt.links.new(cr.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = 1.0
        nt.links.new(bg.outputs[0], out.inputs[0])
        clouds(scene, CLOUDS["night"], 0.55, 20)
        aim(118, 38, 0.10, (0.62, 0.74, 1.0), 1.5)
        scene.view_settings.exposure = 1.9


# ---------------------------------------------------------------- build, light, render


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    MATS = materials()
    built = {}
    objs = []
    cards = {}
    for name in ("tower-a", "tower-b"):
        t = TOWERS[name]
        m = build(t)
        built[name] = m
        root = bpy.data.objects.new(name, None)
        root.location = (t.X0, t.Z0, 0)
        root.rotation_euler = (0, 0, THETA)
        scene.collection.objects.link(root)
        n = 0
        for key, quads in m.q.items():
            card, mat = key.split("|") if "|" in key else ("", key)
            q = np.asarray(quads, dtype=np.float32)
            me = bpy.data.meshes.new(f"{name}:{key}")
            k = len(q)
            n += k
            me.vertices.add(k * 4)
            me.vertices.foreach_set("co", q.reshape(-1))
            me.loops.add(k * 4)
            me.loops.foreach_set("vertex_index", np.arange(k * 4, dtype=np.int32))
            me.polygons.add(k)
            me.polygons.foreach_set("loop_start", np.arange(0, k * 4, 4, dtype=np.int32))
            me.update(calc_edges=True)
            me.materials.append(MATS[mat])
            ob = bpy.data.objects.new(me.name, me)
            ob.parent = root
            scene.collection.objects.link(ob)
            objs.append((name, card, ob))
            if card:
                # Where the card's plants are seen, source px.
                u, v, z = q[..., 0].ravel(), q[..., 1].ravel(), q[..., 2].ravel()
                X, Y = t.X0 + u * COS - v * SIN, t.Z0 + u * SIN + v * COS
                x, y = CX + FOCAL * X / Y, HORIZON - FOCAL * (z - EYE) / Y
                b = cards.setdefault((name, card), [1e9, 1e9, -1e9, -1e9])
                cards[(name, card)] = [min(b[0], x.min()), min(b[1], y.min()), max(b[2], x.max()), max(b[3], y.max())]
        print(f"{name}: {n} faces, {len(m.web)} solid shapes")

    # The ground: dark trees, for bounce light and what the lower glass reflects.
    me = bpy.data.meshes.new("ground")
    s = 3000
    me.from_pydata([(-s, -s, -9), (s, -s, -9), (s, s, -9), (-s, s, -9)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("ground", me)
    me.materials.append(principled("trees", "#2f3d1f", 1.0))
    g.visible_camera = False
    scene.collection.objects.link(g)

    cd = bpy.data.cameras.new("hero")
    cd.sensor_fit = "HORIZONTAL"
    cd.sensor_width = 36
    cd.lens = FOCAL / SRC_W * 36
    cd.shift_x = -(CX - SRC_W / 2) / SRC_W
    cd.shift_y = (HORIZON - SRC_H / 2) / SRC_W
    cd.clip_end = 5000
    cam = bpy.data.objects.new("hero", cd)
    cam.location = (0, 0, EYE)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam

    sd = bpy.data.lights.new("sun", "SUN")
    sun = bpy.data.objects.new("sun", sd)
    scene.collection.objects.link(sun)

    draft = opts["draft"] == "1"
    scale = float(opts.get("draftscale", 2)) if draft else SCALE
    cy = outside.cycles(scene, 32 if draft else int(opts["samples"]))
    cy.max_bounces = 7
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transparent_max_bounces = 10
    cy.sample_clamp_indirect = 6.0
    cy.caustics_reflective = cy.caustics_refractive = False
    cy.adaptive_threshold = 0.02 if draft else 0.01
    outside.look(scene)
    finish.develop(scene, threshold=1.0, strength=0.16, size=0.5)
    r = scene.render
    r.film_transparent = True
    r.resolution_x = int(round(SRC_W * scale))
    r.resolution_y = int(round(SRC_H * scale))
    r.resolution_percentage = 100
    r.use_border = True
    r.use_crop_to_border = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.filter_size = 1.1

    # Each tower's crop of the frame, source px, whole output pixels.
    crops = {}
    for name, t in TOWERS.items():
        us = [t.e["leftFar"], t.e["right"]["end"]]
        # Room for the balconies that stand out on the left and for the crown's corner.
        x0, x1 = us[0] - 9, us[1] + 4
        top = HORIZON - (t.crown - EYE) / (t.Z0 - 0.5) * FOCAL - 5
        x0, top = math.floor(x0 / 2) * 2, math.floor(top / 2) * 2
        crops[name] = (x0, top, math.ceil(x1 / 2) * 2, 1240)
    for k, (x0, y0, x1, y1) in cards.items():
        cards[k] = (math.floor(x0 / 2) * 2 - 2, math.floor(y0 / 2) * 2 - 2, math.ceil(x1 / 2) * 2 + 2, min(1206, math.ceil(y1 / 2) * 2 + 2))
    if opts["export"] == "1":
        export(built, crops, cards)
    if opts["save"]:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opts["save"]))
    if opts["render"] != "1":
        return
    for time in opts["time"].split(","):
        lighting(scene, time, sun)
        shots = [(name, "", crops[name]) for name in which] if "tower" in opts["parts"] else []
        if "cards" in opts["parts"]:
            shots += [(name, card, c) for (name, card), c in cards.items() if name in which]
        for name, card, (x0, y0, x1, y1) in shots:
            # Plants are pictures of their own (cut out by the building), so the building behind
            # them is whole when the page's camera moves.
            for n, c, ob in objs:
                ob.visible_camera = (n, c) == (name, card) if (c or card) else True
                ob.is_holdout = False
                if card and not c:
                    ob.visible_camera = not ob.name.split(":")[1].startswith("glass")
                    ob.is_holdout = True
            if "crop" in opts:  # a detail, for checking
                x0, y0, x1, y1 = map(float, opts["crop"].split(","))
            r.border_min_x, r.border_max_x = x0 / SRC_W, x1 / SRC_W
            r.border_min_y, r.border_max_y = 1 - y1 / SRC_H, 1 - y0 / SRC_H
            r.filepath = os.path.join(OUT, f"{'draft-' if draft else ''}{opts.get('tag', '')}{name}{'-' + card if card else ''}-{time}.png")
            # (No bloom on cut-out plants: it would spill past their outline.)
            r.use_compositing = not card
            print("rendering", r.filepath, flush=True)
            bpy.ops.render.render(write_still=True)
    print("done", flush=True)


def export(built, crops, cards):
    """The camera, crops and solid shapes for the page (metres; see hero/scene.ts)."""
    r3 = lambda v: round(float(v), 3)
    data = {
        "camera": {"focal": FOCAL, "cx": CX, "horizon": HORIZON - CROP_TOP, "eye": EYE, "frame": SRC_W},
        "theta": THETA,
        "storey": STOREY,
        "towers": {},
    }
    for name, t in TOWERS.items():
        x0, y0, x1, y1 = crops[name]
        boxes = built[name].web
        seen = {}
        # Shapes that repeat floor after floor are written once, with the floors they stand on.
        for u0, u1, v0, v1, z0, z1 in boxes:
            n = math.floor((z0 + 0.25) / STOREY)
            if z1 - z0 > STOREY * 1.2 or n < 0 or n >= t.floors:
                n = 0
            key = tuple(r3(v) for v in (u0, u1, v0, v1, z0 - n * STOREY, z1 - n * STOREY))
            seen.setdefault(key, []).append(n)
        shapes = []
        for key, ns in seen.items():
            ns = sorted(set(ns))
            shapes.append([*key, ns[0], len(ns)] if ns == list(range(ns[0], ns[0] + len(ns))) else [*key, ns[0], 1])
            if ns != list(range(ns[0], ns[0] + len(ns))):
                for k in ns[1:]:
                    shapes.append([*key, k, 1])
        data["towers"][name] = {
            "at": [r3(t.X0), r3(t.Z0)],
            "floors": t.floors,
            "width": r3(t.u(t.e["right"]["end"], 1.1)),
            "left": r3(t.u(t.e["left"]["end"], t.v(t.e["side"]))),
            "setback": r3(t.v(t.e["side"])),
            "back": r3(t.v(t.e["leftFar"], t.u(t.e["left"]["end"], t.v(t.e["side"])))),
            "front": r3(t.u(t.e["front"]["end"])),
            "rightFloors": t.e["rightFloors"],
            "top": r3(t.crown),
            # The render's crop, frame px (source px less the sky the page drops).
            "crop": [x0, y0 - CROP_TOP, x1, y1 - CROP_TOP],
            "shapes": shapes,
            # Plants, each a picture on an upright plane (parallel to the front) at depth v.
            "cards": {c: {"v": r3(t.vCard[c]), "crop": [x0, y0 - CROP_TOP, x1, y1 - CROP_TOP]} for (n, c), (x0, y0, x1, y1) in cards.items() if n == name},
        }
        print(f"{name}: {len(shapes)} shapes for the page")
    with open(os.path.join(OUT, "towers.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))


main()
