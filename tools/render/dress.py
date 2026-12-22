"""
What turns the plain 3D build of a home into a furnished one for the renders (scene.py):

  - bed linen, throws, pillows and cushions, shaped by Blender's cloth simulation;
  - upholstery with rounded, slightly crowned cushions;
  - pleated curtains and thick woven rugs;
  - a false ceiling with a lit cove, and panel mouldings on the plain walls;
  - framed prints, real books, vases, fruit, small plants and ceiling fans.

Everything keeps the footprint of the piece it replaces, so rooms still match the floor plan
and the 3D home the walk-through is laid over. Simulated shapes are kept in cache/sim, so only
the first run waits for them.
"""
import hashlib
import math
import os

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
SIM = os.path.join(CACHE, "sim")
ART = os.path.join(CACHE, "art")
FT = 0.3048

TURN = {"top": 0.0, "bottom": math.pi, "left": math.pi / 2, "right": -math.pi / 2}


# ---------------------------------------------------------------- geometry helpers


def inside(poly, p):
    x, y = p
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def edges(poly):
    return list(zip(poly, poly[1:] + poly[:1]))


def seg_dist(p, a, b):
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)


def boxes(part):
    """The boxes a part is made of, as (centre, axes, half sizes); the axes are the box's own."""
    v = np.array(part["v"], dtype=float).reshape(-1, 3)
    out = []
    for k in range(0, len(v) - 23, 24):
        pts = np.unique(np.round(v[k : k + 24], 4), axis=0)
        if len(pts) != 8:
            continue
        a = pts[0]
        d = pts[1:] - a
        far = d[np.argmax((d**2).sum(axis=1))]
        best = None
        for i in range(7):
            for j in range(i + 1, 7):
                for m in range(j + 1, 7):
                    e = d[[i, j, m]]
                    miss = np.abs(e.sum(axis=0) - far).max() + abs(e[0] @ e[1]) + abs(e[1] @ e[2]) + abs(e[0] @ e[2])
                    if best is None or miss < best[0]:
                        best = (miss, e)
        e = best[1]
        size = np.linalg.norm(e, axis=1)
        axes = e / size[:, None]
        # Upright-most axis last, pointing up; the longer of the others first; right-handed.
        up = int(np.argmax(np.abs(axes[:, 2])))
        rest = sorted([i for i in range(3) if i != up], key=lambda i: -size[i])
        order = rest + [up]
        axes, size = axes[order], size[order]
        if axes[2][2] < 0:
            axes[2] = -axes[2]
        if np.dot(np.cross(axes[0], axes[1]), axes[2]) < 0:
            axes[1] = -axes[1]
        out.append((pts.mean(axis=0), axes, size / 2))
    return out


def pieces(part):
    """The separate solids in a part, as lists of vertex numbers (joined where corners meet)."""
    v = np.round(np.array(part["v"], dtype=float).reshape(-1, 3), 4)
    _, key = np.unique(v, axis=0, return_inverse=True)
    key = key.reshape(-1)
    parent = list(range(key.max() + 1))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    f = part["f"]
    for k in range(0, len(f), 3):
        a, b, c = (find(key[f[k + j]]) for j in range(3))
        parent[b] = a
        parent[find(c)] = a
    groups = {}
    for i, q in enumerate(key):
        groups.setdefault(find(q), []).append(i)
    return v, list(groups.values())


def without(part, drop):
    """The part with some vertices' solids left out."""
    f = part["f"]
    keep = [k for k in range(0, len(f), 3) if f[k] not in drop]
    return {**part, "f": [f[k + j] for k in keep for j in range(3)]}


def mesh(name, verts, faces, uvs=None, mats=(), smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    layer = me.uv_layers.new(name="UV")
    if uvs is not None:
        idx = np.empty(len(me.loops), dtype=np.int32)
        me.loops.foreach_get("vertex_index", idx)
        layer.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[idx].reshape(-1))
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()
    return me


def box_uv(me):
    """Texture coordinates in feet, each face laid flat along its own facing."""
    layer = me.uv_layers.active or me.uv_layers.new(name="UV")
    for p in me.polygons:
        n = p.normal
        a = max(range(3), key=lambda i: abs(n[i]))
        u, w = [(1, 2), (0, 2), (0, 1)][a]
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            layer.data[li].uv = (co[u] / FT, co[w] / FT)


def soft_box(name, half, r, crown=(0, 0, 0), step=0.025):
    """A box with rounded edges whose faces swell by `crown` (metres, per axis) at their middles."""
    half = np.array(half, dtype=float)
    r = min(r, half.min() * 0.95)
    verts, faces = [], []
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3
        nu = int(np.clip(round(2 * half[u] / step), 4, 90))
        nw = int(np.clip(round(2 * half[w] / step), 4, 90))
        # Finer towards the edges, where it curves.
        gu = np.sin(np.linspace(-1, 1, nu + 1) * math.pi / 2)
        gw = np.sin(np.linspace(-1, 1, nw + 1) * math.pi / 2)
        U, V = np.meshgrid(gu, gw, indexing="ij")
        for s in (-1, 1):
            p = np.zeros((nu + 1, nw + 1, 3))
            p[..., a] = s * half[a]
            p[..., u] = U * half[u]
            p[..., w] = V * half[w]
            core = np.clip(p, -(half - r), half - r)
            d = p - core
            ln = np.linalg.norm(d, axis=-1, keepdims=True)
            p = core + d / np.maximum(ln, 1e-9) * r
            p[..., a] += s * crown[a] * (1 - U**2) * (1 - V**2)
            base = len(verts)
            verts.extend(p.reshape(-1, 3))
            for i in range(nu):
                for j in range(nw):
                    q = [base + i * (nw + 1) + j, base + (i + 1) * (nw + 1) + j, base + (i + 1) * (nw + 1) + j + 1, base + i * (nw + 1) + j + 1]
                    faces.append(q if s > 0 else q[::-1])
    me = mesh(name, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    box_uv(me)
    return me


# ---------------------------------------------------------------- cloth


def sim_scene():
    sc = bpy.data.scenes.get("sim")
    if sc is None:
        sc = bpy.data.scenes.new("sim")
        sc.render.fps = 24
    for o in list(sc.collection.objects):
        bpy.data.objects.remove(o)
    return sc


def cached(key, make):
    """The vertices `make` returns, kept on disk under everything they depend on."""
    os.makedirs(SIM, exist_ok=True)
    path = os.path.join(SIM, hashlib.sha1(repr(key).encode()).hexdigest()[:16] + ".npy")
    if os.path.exists(path):
        return np.load(path)
    out = make()
    np.save(path, out)
    return out


def run_cloth(sc, ob, frames):
    for f in range(1, frames + 1):
        sc.frame_set(f)
    dg = sc.view_layers[0].depsgraph
    dg.update()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3)


def grid(w, d, step):
    """A flat cloth w × d about the origin: points, faces and texture coordinates in feet."""
    nx, ny = max(2, round(w / step)), max(2, round(d / step))
    xs, ys = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-d / 2, d / 2, ny + 1)
    X, Y = np.meshgrid(xs, ys, indexing="ij")
    pts = np.stack([X, Y, np.zeros_like(X)], axis=-1).reshape(-1, 3)
    k = np.arange((nx + 1) * (ny + 1)).reshape(nx + 1, ny + 1)
    faces = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], axis=-1).reshape(-1, 4)
    return pts, faces, pts[:, :2] / FT


def drape(w, d, at, solids, grow=0.05, step=0.03, frames=45, mass=0.35, bend=0.6, seed=0):
    """
    A cloth w × d dropped from `at` onto `solids` (meshes as (points, faces)). `grow` is how much
    bigger than its cut the cloth settles, which is what gathers it into natural folds.
    """
    pts, faces, uv = grid(w, d, step)
    rng = np.random.default_rng(seed)
    pts = pts + np.array(at)
    pts[:, 2] += rng.normal(0, 0.002, len(pts))

    def make():
        sc = sim_scene()
        for i, (sp, sf) in enumerate(solids):
            o = bpy.data.objects.new(f"solid{i}", mesh(f"solid{i}", sp, sf))
            sc.collection.objects.link(o)
            o.modifiers.new("c", "COLLISION")
            o.collision.thickness_outer = 0.012
            o.collision.cloth_friction = 12
        o = bpy.data.objects.new("cloth", mesh("cloth", pts, faces))
        sc.collection.objects.link(o)
        m = o.modifiers.new("cloth", "CLOTH")
        s = m.settings
        s.quality = 8
        s.mass = mass
        s.tension_stiffness = s.compression_stiffness = 18
        s.shear_stiffness = 8
        s.bending_stiffness = bend
        s.air_damping = 2.0
        s.shrink_min = -grow
        m.collision_settings.collision_quality = 3
        m.collision_settings.distance_min = 0.008
        m.collision_settings.use_self_collision = True
        m.collision_settings.self_distance_min = 0.008
        m.point_cache.frame_end = frames
        return run_cloth(sc, o, frames)

    solid_key = [(np.round(np.asarray(p, dtype=float), 3).tobytes(), len(f)) for p, f in solids]
    key = ("drape3", w, d, tuple(np.round(at, 4)), grow, step, frames, mass, bend, seed, solid_key)
    return cached(key, make), faces, uv


def folded(cloth, w, d, step, deep, lift):
    """
    The top `deep` metres of a draped cloth (w × d, cut at `step`) folded back over itself: a band
    that lies on it at a height of `lift`, rolled over the cloth's far edge.
    """
    nx, ny = max(2, round(w / step)), max(2, round(d / step))
    p = np.asarray(cloth[0], dtype=float).reshape(nx + 1, ny + 1, 3)[:, -(round(deep / step) + 1) :]
    out = np.cross(np.gradient(p, axis=0), np.gradient(p, axis=1))
    out /= np.linalg.norm(out, axis=2, keepdims=True)
    on = p[:, -1] - p[:, -2]
    on /= np.linalg.norm(on, axis=1, keepdims=True)
    band = p + out * lift
    end, up = p[:, -1], out[:, -1]
    roll = [end + on * lift * 0.45 + up * lift * 0.75, end + on * lift * 0.6 + up * lift * 0.3, end + on * lift * 0.3 - up * lift * 0.1]
    band = np.concatenate([band, np.stack(roll, axis=1)], axis=1)
    ni, nj = band.shape[:2]
    k = np.arange(ni * nj).reshape(ni, nj)
    faces = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], axis=-1).reshape(-1, 4)
    I, J = np.meshgrid(np.arange(ni), np.arange(nj), indexing="ij")
    return band.reshape(-1, 3), faces, np.stack([I, J], axis=-1).reshape(-1, 2) * step / FT


def pillow(w, h, puff=1.0, seed=0, step=0.018):
    """A stuffed pillow w × h lying flat about the origin: two sheets sewn round the edge and blown up."""
    p, f, uv = grid(w, h, step)
    n = len(p)
    X = np.abs(p[:, 0]) / (w / 2)
    Y = np.abs(p[:, 1]) / (h / 2)
    rim = (X > 1 - 1e-6) | (Y > 1 - 1e-6)
    rng = np.random.default_rng(seed)
    # Cut a little full along the sides, so the corners are not left sticking out once it is stuffed.
    full = np.stack([p[:, 0] * (1 + 0.075 * (1 - Y**2)), p[:, 1] * (1 + 0.075 * (1 - X**2)), p[:, 2]], axis=1)
    p = full * np.array([0.965, 0.965, 1])
    lift = 0.012 * np.minimum(1, 6 * np.minimum(1 - X, 1 - Y)) + rng.normal(0, 0.0006, n)
    top = p + np.stack([np.zeros(n), np.zeros(n), np.where(rim, 0, lift)], axis=1)
    # The bottom sheet shares the rim with the top one.
    index = np.where(rim, np.arange(n), n + np.cumsum(~rim) - 1)
    low = p[~rim] - np.stack([np.zeros((~rim).sum())] * 2 + [lift[~rim]], axis=1)
    verts = np.concatenate([top, low])
    faces = np.concatenate([f, index[f][:, ::-1]])
    uvs = np.concatenate([uv, uv[~rim]])

    def make():
        sc = sim_scene()
        sc.use_gravity = False
        o = bpy.data.objects.new("pillow", mesh("pillow", verts, faces))
        sc.collection.objects.link(o)
        m = o.modifiers.new("cloth", "CLOTH")
        s = m.settings
        s.quality = 8
        s.mass = 0.15
        s.tension_stiffness = s.compression_stiffness = 20
        s.shear_stiffness = 10
        s.bending_stiffness = 0.15
        s.air_damping = 6
        s.use_pressure = True
        s.uniform_pressure_force = 4.6 * puff
        s.shrink_min = -0.045
        m.collision_settings.use_collision = False
        m.point_cache.frame_end = 60
        out = run_cloth(sc, o, 45)
        sc.use_gravity = True
        return out

    return cached(("pillow5", w, h, puff, seed, step), make), faces, uvs


# ---------------------------------------------------------------- the dresser


class Dresser:
    """
    Goes over a home's parts before they are built, taking out the plain stand-ins (`filter`),
    then adds what replaces them (`furnish`). `mat(name)` gives a finished material, `place`
    puts a Poly Haven model, `light` a lamp.
    """

    def __init__(self, data, col, mat, place, light):
        self.d = data
        self.col = col
        self.mat = mat
        self.place = place
        self.light = light
        self.jobs = []
        self.items = {it["i"]: it for it in data["items"]}
        self.ceil = data["ceiling"]
        for it in data["items"]:
            it["room"] = next((r for r in data["rooms"] if inside(r["outline"], it["centre"])), None)
            it["style"] = it["room"]["style"] if it["room"] else "balcony"

    # ---- adding things

    def add(self, name, me, matrix=None, displace=None):
        ob = bpy.data.objects.new(name, me)
        self.col.objects.link(ob)
        if matrix is not None:
            ob.matrix_world = matrix
        if displace:
            for size, strength in displace:
                t = bpy.data.textures.get(f"clouds{size}") or bpy.data.textures.new(f"clouds{size}", "CLOUDS")
                t.noise_scale = size
                m = ob.modifiers.new("d", "DISPLACE")
                m.texture = t
                m.strength = strength
                m.mid_level = 0.5
                m.texture_coords = "GLOBAL"
        return ob

    def sheet(self, name, sim, matrix, mat, thick=0.0, sub=1, creases=None):
        co, faces, uv = sim
        ob = self.add(name, mesh(name, co, faces, uv, [self.mat(mat)]), matrix)
        if sub:
            m = ob.modifiers.new("smooth", "SUBSURF")
            m.levels = m.render_levels = sub
        self.crease(ob, creases or ((0.11, 0.006), (0.035, 0.0022)))
        if thick:
            m = ob.modifiers.new("thick", "SOLIDIFY")
            m.thickness = thick
            m.offset = 1
        return ob

    def crease(self, ob, sizes):
        """Soft creases: folded noise, which rises to ridges as cloth does, at a few sizes."""
        for size, strength in sizes:
            t = bpy.data.textures.get(f"crease{size}")
            if not t:
                t = bpy.data.textures.new(f"crease{size}", "MUSGRAVE")
                t.musgrave_type = "RIDGED_MULTIFRACTAL"
                t.noise_scale = size
                t.octaves = 2
                t.offset = 0.9
                t.gain = 1.2
                t.noise_intensity = 0.7
            m = ob.modifiers.new("crease", "DISPLACE")
            m.texture = t
            m.strength = strength
            m.mid_level = 0.6
            m.texture_coords = "GLOBAL"

    def block(self, name, lo, hi, mat, matrix=None, r=0.0):
        lo, hi = np.array(lo, dtype=float), np.array(hi, dtype=float)
        half = (hi - lo) / 2
        me = soft_box(name, half, r or min(0.002, half.min() * 0.5), step=max(0.05, half.max()))
        me.materials.append(self.mat(mat))
        m = Matrix.Translation(Vector((lo + hi) / 2))
        return self.add(name, me, (matrix @ m) if matrix else m)

    def frame(self, it):
        """The item's own space: x along it, −y out from its back, z up; and its width and depth."""
        turned = it["back"] in ("left", "right")
        w, d = it["size"]
        m = Matrix.Translation((it["centre"][0], it["centre"][1], 0)) @ Matrix.Rotation(TURN[it["back"]], 4, "Z")
        return m, (d if turned else w), (w if turned else d)

    # ---- taking out the stand-ins

    CUSHIONS = {"indigo", "olive", "rust", "mustard", "sage", "blue"}

    def filter(self, parts):
        out = []
        by = {}
        parts = self.sinks(parts)
        for p in parts:
            by.setdefault(p["tag"], []).append(p)
        for tag, ps in by.items():
            bits = tag.split(":")
            kind = bits[2] if bits[0] == "item" else bits[0]
            it = self.items.get(int(bits[1])) if bits[0] == "item" else None
            ps = self.small_plants(tag, kind, ps)
            for p in ps:
                mat = p["mat"]
                if kind == "bed" and mat not in ("walnut", "walnutDark", "fluted"):
                    continue
                if kind == "rug":
                    continue
                if mat == "curtain":
                    self.jobs.append(("curtain", tag, p))
                    continue
                if mat == "books" and kind in ("nightstand", "sideTable", "coffeeTable", "tv", "console", "desk"):
                    self.jobs.append(("books", tag, p))
                    continue
                if mat == "books" and kind == "shelf":
                    self.jobs.append(("row", it, p))
                    continue
                if mat == "carved" and kind == "art":
                    self.jobs.append(("art", it, p))
                    continue
                if mat == "photo":
                    self.jobs.append(("photos", it, p))
                    continue
                if kind == "diningTable" and mat == "ceramic":
                    self.jobs.append(("centrepiece", it, p))
                    continue
                if kind in ("sofa", "loungeChair", "armchair", "chair", "desk", "windowSeat") and mat in self.CUSHIONS | {"linen", "cushionWhite"}:
                    bs = boxes(p)
                    if len(bs) * 24 == len(p["v"]) // 3 and min(b[2].min() for b in bs) > 0.012:
                        self.jobs.append(("soft", tag, mat, bs))
                        continue
                if bits[0] == "shell" and mat in ("lamp", "aluminium") and self.cove(int(bits[1])):
                    continue
                out.append(p)
        for it in self.d["items"]:
            if it["kind"] == "bed":
                self.jobs.append(("bed", it))
            if it["kind"] == "rug":
                self.jobs.append(("rug", it))
        return out

    def sinks(self, parts):
        """
        The sinks drawn as flat plates become bowls let into the worktop: the plates go, and the
        worktop and cabinet they lie in are rebuilt round the hole.
        """
        holes = []
        left = []
        for p in parts:
            if p["tag"].endswith(":sink") and p["mat"] in ("steel", "steelDark"):
                drop = set()
                for k in range(0, len(p["v"]) // 3 - 23, 24):
                    v = np.array(p["v"][3 * k : 3 * (k + 24)]).reshape(-1, 3)
                    size = np.ptp(v, axis=0)
                    if size[2] < 0.006 and min(size[:2]) > 0.2:
                        drop |= set(range(k, k + 24))
                        if p["mat"] == "steelDark":
                            holes.append((v.min(axis=0), v.max(axis=0)))
                if drop:
                    p = without(p, drop)
            if p["f"]:
                left.append(p)
        out = []
        deep = 0.19
        for p in left:
            if p["tag"].split(":")[-1] in ("sink", "counter") and p["mat"] in ("quartz", "walnut") and len(p["v"]) % 72 == 0:
                drop = set()
                for k in range(0, len(p["v"]) // 3, 24):
                    v = np.array(p["v"][3 * k : 3 * (k + 24)]).reshape(-1, 3)
                    a, b = v.min(axis=0), v.max(axis=0)
                    for lo, hi in holes:
                        if (a[:2] < lo[:2]).all() and (b[:2] > hi[:2]).all() and b[2] > lo[2] - 0.08:
                            drop |= set(range(k, k + 24))
                            self.jobs.append(("pierced", p["mat"], a, b, lo, hi, lo[2] - deep - 0.01))
                if drop:
                    p = without(p, drop)
            if p["f"]:
                out.append(p)
        for lo, hi in holes:
            self.jobs.append(("bowl", lo, hi, deep))
        return out

    def pierced(self, n, mat, a, b, lo, hi, floor):
        """A block with a hole down through it, as the blocks left round the hole and under it."""
        z = max(float(a[2]), floor)
        for k, (p, q) in enumerate((((a[0], a[1]), (b[0], lo[1])), ((a[0], hi[1]), (b[0], b[1])), ((a[0], lo[1]), (lo[0], hi[1])), ((hi[0], lo[1]), (b[0], hi[1])))):
            self.block(f"pierced{n}~{k}", (*p, a[2]), (*q, b[2]), mat, r=0.0004)
        if z > a[2]:
            self.block(f"pierced{n}~low", (lo[0], lo[1], a[2]), (hi[0], hi[1], z), mat, r=0.0004)

    def bowl(self, n, lo, hi, deep):
        """A pressed steel bowl: a thin rim on the worktop, rounded sides, a waste in the middle."""
        c = (lo + hi) / 2
        hx, hy = (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2
        seg = 12
        rings = []
        # (how far in from the hole's edge, corner radius, height above the worktop)
        for inset, r, z in ((-0.014, 0.03, 0.0), (-0.013, 0.03, 0.0025), (0.0, 0.03, 0.003), (0.004, 0.03, -0.002), (0.008, 0.035, -deep + 0.035), (0.018, 0.04, -deep + 0.012), (0.042, 0.03, -deep)):
            ring = []
            for q, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for i in range(seg + 1):
                    t = math.pi / 2 * (q + i / seg)
                    ring.append((sx * (hx - inset - r) + r * math.cos(t), sy * (hy - inset - r) + r * math.sin(t), z))
            rings.append(ring)
        m = len(rings[0])
        verts = [v for r in rings for v in r]
        faces = [(k * m + i, k * m + (i + 1) % m, (k + 1) * m + (i + 1) % m, (k + 1) * m + i) for k in range(len(rings) - 1) for i in range(m)]
        faces.append(tuple(range((len(rings) - 1) * m, len(rings) * m)))
        self.add("bowl", mesh("bowl", verts, faces, [(v[0] / FT, v[1] / FT) for v in verts], [self.mat("steel")]), Matrix.Translation((c[0], c[1], float(lo[2]))))
        ring = [(math.cos(2 * math.pi * i / 28), math.sin(2 * math.pi * i / 28)) for i in range(28)]
        for r, z, mat in ((0.045, 0.0015, "steelDark"), (0.026, 0.0025, "blackMetal")):
            me = mesh("waste", [(x * r, y * r, 0) for x, y in ring], [tuple(range(28))], None, [self.mat(mat)], smooth=False)
            self.add("waste", me, Matrix.Translation((c[0], c[1], float(lo[2]) - deep + z)))

    def small_plants(self, tag, kind, ps):
        """The little balls of leaves in pots make way for a real small plant."""
        if kind in ("plant", "plantTall", "planter", "garden"):
            return ps
        leaf = next((p for p in ps if p["mat"] == "leafLight"), None)
        if not leaf:
            return ps
        if kind == "diningTable":
            return [p for p in ps if p is not leaf]
        v = np.array(leaf["v"]).reshape(-1, 3)
        lo, hi = v.min(axis=0), v.max(axis=0)
        c = (lo + hi) / 2
        base = lo[2]
        out = []
        for p in ps:
            if p is leaf:
                continue
            if p["mat"] in ("ceramic", "potWhite", "terracotta"):
                pv, groups = pieces(p)
                drop = set()
                for g in groups:
                    a, b = pv[g].min(axis=0), pv[g].max(axis=0)
                    near = np.hypot(*((a + b) / 2 - c)[:2]) < 0.06
                    if near and max(b[0] - a[0], b[1] - a[1]) < 0.22 and b[2] - a[2] < 0.4 and a[2] < c[2]:
                        drop |= set(g)
                        base = min(base, a[2])
                if drop:
                    p = without(p, drop)
                    if not p["f"]:
                        continue
            out.append(p)
        self.jobs.append(("plant", (c[0], c[1]), float(base), float(hi[2] - base)))
        return out

    # ---- putting the real ones in

    def furnish(self):
        for n, job in enumerate(self.jobs):
            getattr(self, job[0])(n, *job[1:])
        self.ceilings()
        self.mouldings()
        self.fans()

    def soft(self, n, tag, mat, bs):
        kind = tag.split(":")[2]
        for k, (c, ax, half) in enumerate(bs):
            m = Matrix(((ax[0][0], ax[1][0], ax[2][0], c[0]), (ax[0][1], ax[1][1], ax[2][1], c[1]), (ax[0][2], ax[1][2], ax[2][2], c[2]), (0, 0, 0, 1)))
            name = f"{tag}~{mat}{k}"
            thin = int(np.argmin(half))
            if mat in self.CUSHIONS and kind in ("sofa", "windowSeat"):
                # A scatter cushion, standing: its thin axis is the way it faces.
                size = float(2 * np.sort(half)[1] * 1.12)
                face = Vector(ax[thin])
                self.cushion(name, Vector(c), face, Vector(ax[2]), size, size, mat, n + k)
                continue
            big = half.min() * 2 > 0.16
            base = kind == "sofa" and (half[2] > 0.1 or c[2] - half[2] < 0.12)
            crown = [0.0, 0.0, 0.0]
            if not base:
                crown[thin] = min(0.03, half[thin] * (0.35 if big else 0.55))
            r = min(0.055 if not base else 0.035, half[thin] * 0.9)
            me = soft_box(name, half + (0.004 if not base else 0.0), r, crown)
            me.materials.append(self.mat("soft:" + mat))
            self.add(name, me, m, displace=[(0.35, 0.012 if not base else 0.005), (0.09, 0.0035)])

    def cushion(self, name, c, face, up, w, h, mat, seed, puff=1.0):
        """A stuffed cushion centred at c, looking along `face`, its top towards `up`."""
        sim = pillow(round(w, 2), round(h, 2), puff, seed % 3)
        z = face.normalized()
        y = (up - z * up.dot(z)).normalized()
        x = y.cross(z)
        m = Matrix(((x[0], y[0], z[0], c[0]), (x[1], y[1], z[1], c[1]), (x[2], y[2], z[2], c[2]), (0, 0, 0, 1)))
        return self.sheet(name, sim, m, "soft:" + mat)

    def bed(self, n, it):
        m, W, D = self.frame(it)
        st = it["style"]
        name = f"item:{it['i']}:bed"
        back = D / 2 - (0.455 if st == "b3" else 0.2) * FT
        foot = -D / 2
        top = 1.62 * FT
        if st == "b3":
            # An upholstered headboard in soft upright channels.
            hw, k = W + 0.2 * FT, 9
            cw = hw / k
            for i in range(k):
                me = soft_box(name, (cw / 2 - 0.002, 0.045, 1.4 * FT), 0.04, (0, 0.012, 0))
                me.materials.append(self.mat("soft:upholstery"))
                self.add(f"{name}~head{i}", me, m @ Matrix.Translation((-hw / 2 + cw * (i + 0.5), back + 0.05, 2.55 * FT)))
        # Mattress in its fitted sheet, sitting in the frame.
        L = back - foot - 0.03
        mid = (back + foot) / 2
        me = soft_box(name, (W / 2 - 0.035, L / 2 - 0.02, (top - 0.98 * FT) / 2), 0.05, (0, 0, 0.012))
        me.materials.append(self.mat("soft:bedding"))
        self.add(f"{name}~mattress", me, m @ Matrix.Translation((0, mid, (top + 0.98 * FT) / 2)))

        def solid(half, at, r):
            s = soft_box("s", half, r, step=0.06)
            p = np.array([v.co for v in s.vertices]) + np.array(at)
            f = [tuple(q.vertices) for q in s.polygons]
            bpy.data.meshes.remove(s)
            return p, f

        under = [solid((W / 2 - 0.03, L / 2, top / 2), (0, mid, top / 2), 0.045), solid((W / 2 + 0.005, L / 2 + 0.012, 0.155), (0, mid, 0.155), 0.01), solid((2.0, 2.0, 0.05), (0, 0, -0.045), 0.01)]
        # The duvet, from the pillows down over the sides and the foot.
        start = back - 0.62
        hang = 0.27
        dl = start - foot + hang
        creases = ((0.34, 0.03), (0.13, 0.011), (0.04, 0.003))
        duvet = drape(W + 2 * hang, dl, (0, start - dl / 2, top + 0.06), under, grow=0.055, step=0.032, mass=0.5, bend=2.5, seed=n)
        self.sheet(f"{name}~duvet", duvet, m, "soft:bedding", thick=0.028, creases=creases)
        # The sheet turned back over its edge, and a throw across the foot.
        over = [(duvet[0] + np.array([0, 0, 0.034]), duvet[1]), under[1], under[2]]
        turn = folded(duvet, W + 2 * hang, dl, 0.032, 0.34, 0.036)
        self.sheet(f"{name}~turn", turn, m, "soft:cushionWhite", thick=0.008, creases=creases)
        colour = {"master": "olive", "b3": "sage"}.get(st, "patchwork")
        tl = 0.62
        throw = drape(W + 2 * hang + 0.04, tl, (0.01, foot + 0.12 + tl / 2, top + 0.16), over, grow=0.05, step=0.028, mass=0.35, bend=0.7, seed=n + 2)
        self.sheet(f"{name}~throw", throw, m, "soft:" + colour if colour != "patchwork" else "patchwork", thick=0.012)
        # Pillows: two leaning on the headboard, two before them, then the cushions.
        pw = min(0.72, W / 2 - 0.06)

        def lean(x, y, w, h, tilt, mat, seed, turn=0.0, puff=1.0, sink=0.02):
            t = math.radians(tilt)
            face = Matrix.Rotation(turn, 3, "Z") @ Vector((0, -math.cos(t), math.sin(t)))
            up = Matrix.Rotation(turn, 3, "Z") @ Vector((0, math.sin(t), math.cos(t)))
            c = Vector((x, y, top + h / 2 * math.cos(t) - sink + 0.03))
            sim = pillow(round(w, 2), round(h, 2), puff, seed % 3)
            xx = up.cross(face)
            loc = Matrix(((xx[0], up[0], face[0], c[0]), (xx[1], up[1], face[1], c[1]), (xx[2], up[2], face[2], c[2]), (0, 0, 0, 1)))
            self.sheet(f"{name}~p{x:.2f}{y:.2f}", sim, m @ loc, "soft:" + mat)

        for s in (-1, 1):
            lean(s * W / 4, back - 0.17, pw, 0.46, 24, "bedding", n + (s > 0))
            lean(s * W / 4 * 0.98, back - 0.35, pw * 0.94, 0.42, 34, "linen", n + 1 + (s > 0), turn=-s * 0.04)
        cs = {"master": ("rust", "olive", "rust"), "b3": ("mustard", "sage", "mustard")}.get(st, ("blue", "indigo", "blue"))
        lean(-W / 5.2, back - 0.52, 0.44, 0.44, 36, cs[0], n, turn=0.1)
        lean(W / 5.2, back - 0.52, 0.44, 0.44, 38, cs[2], n + 1, turn=-0.12)
        lean(0, back - 0.63, 0.5, 0.3, 42, cs[1], n + 2)

    def rug(self, n, it):
        """A thick woven rug: a dense pile with a border, its edge not quite straight."""
        w, d = it["size"]
        mat = {"b2": "rugVintage", "b3": "rugNavy"}.get(it["style"], "rugCream")
        me = soft_box("rug", (w / 2, d / 2, 0.009), 0.008, step=0.03)
        for v in me.vertices:
            v.co.x += 0.004 * math.sin(v.co.y * 9 + n)
            v.co.y += 0.004 * math.sin(v.co.x * 8 + n)
        lay = me.uv_layers.active
        for lp in me.loops:
            co = me.vertices[lp.vertex_index].co
            lay.data[lp.index].uv = (co.x / FT, co.y / FT)
        me.materials.append(self.mat(mat))
        ob = self.add(f"item:{it['i']}:rug", me, Matrix.Translation((it["centre"][0], it["centre"][1], 0.011)), displace=[(0.02, 0.004)])
        ob["half"] = (w / 2, d / 2)

    def curtain(self, n, tag, part):
        """A full, pleated curtain on its rod, in place of each flat one."""
        v = np.array(part["v"]).reshape(-1, 3)
        for k in range(0, len(v) - 37, 38):
            p = v[k : k + 38]
            z1 = p[:, 2].max()
            row = p[p[:, 2] > z1 - 0.01][:, :2]
            c = row.mean(axis=0)
            _, _, vt = np.linalg.svd(row - c)
            u = vt[0]
            w = np.ptp((row - c) @ u)
            nrm = np.array([-u[1], u[0]])
            width = w * 1.15
            nx, nz = 220, 36
            s = np.linspace(0, 1, nx + 1)
            t = np.linspace(0, 1, nz + 1)
            S, T = np.meshgrid(s, t, indexing="ij")
            rng = np.random.default_rng(n * 7 + k)
            ph = rng.uniform(0, 6.28, 4)
            folds = 8
            # Pinched even pleats at the rod, loosening and drifting on the way down.
            phase = 2 * math.pi * folds * S + 0.9 * T * np.sin(2 * math.pi * 1.3 * S + ph[0]) + 0.5 * T**2 * np.sin(2 * math.pi * 2.7 * S + ph[1])
            amp = 0.032 + 0.022 * T * (1 + 0.5 * np.sin(2 * math.pi * 1.7 * S + ph[2]))
            depth = amp * (np.sin(phase) + 0.18 * np.sin(2 * phase + ph[3]))
            along = (S - 0.5) * width * (1 - 0.07 * np.sin(math.pi * T) ** 2) + 0.012 * np.cos(phase)
            z = z1 - T * (z1 - 0.012) + 0.0
            xy = c + along[..., None] * u + depth[..., None] * nrm
            pts = np.concatenate([xy, z[..., None]], axis=-1).reshape(-1, 3)
            q = np.arange((nx + 1) * (nz + 1)).reshape(nx + 1, nz + 1)
            faces = np.stack([q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:]], axis=-1).reshape(-1, 4)
            uv = np.stack([S * w * 2.4 / FT, -z / FT], axis=-1).reshape(-1, 2)
            self.add(f"{tag}|curtain{k}", mesh("curtain", pts, faces, uv, [self.mat("curtain")]))

    def books(self, n, tag, part):
        """Real books in place of each stack of blocks."""
        bs = boxes(part)
        for i in range(0, len(bs), 2):
            stack = bs[i : i + 2]
            c, ax, half = stack[0]
            z = c[2] - half[2]
            turn = math.atan2(ax[0][1], ax[0][0])
            self.place("books", (c[0], c[1]), None, z, turn=turn + 0.1 * ((n + i) % 3), pick=n + i)

    def row(self, n, it, part):
        """A shelf's block of spines becomes a row of real books."""
        c, ax, half = boxes(part)[0]
        out = self.frame(it)[0].to_3x3() @ Vector((0, -1, 0))
        u = np.array([-out.y, out.x])
        w = max(half[0] * abs(ax[0][:2] @ u), half[1] * abs(ax[1][:2] @ u))
        a, b = c[:2] - u * w, c[:2] + u * w
        self.place("shelf_books", (tuple(a), tuple(b), float(c[2] - half[2]), float(2 * half[2]), (out.x, out.y)), None, pick=n)

    def plant(self, n, at, z, height):
        self.place("potted_plant_04", at, max(0.16, min(0.27, height * 1.15)), z, turn=n * 1.3)

    def centrepiece(self, n, it, part):
        """The dining table: a jug, and a wooden bowl of fruit."""
        v = np.array(part["v"]).reshape(-1, 3)
        z = float(v[:, 2].min())
        m, W, D = self.frame(it)
        c = v[:, :2].mean(axis=0)
        along = m.to_3x3() @ (Vector((1, 0, 0)) if W >= D else Vector((0, 1, 0)))
        self.place("ceramic_vase_04", (c[0] - along.x * 0.09, c[1] - along.y * 0.09), 0.27, z)
        b = (c[0] + along.x * 0.17, c[1] + along.y * 0.17)
        self.place("wooden_bowl_01", b, None, z, scale=0.85)
        for k, (dx, dy) in enumerate(((-0.055, -0.02), (0.045, -0.045), (0.02, 0.055))):
            self.place("food_apple_01", (b[0] + dx, b[1] + dy), None, z + 0.028, turn=k * 2.1, scale=0.85)

    def print_(self, name, c, u, n, w, h, picture, matte=0.0):
        """A picture w × h on a wall: a framed print on the plane through c facing n."""
        x, y, z = Vector(u), Vector((0, 0, 1)), Vector(n)
        m = Matrix(((x[0], y[0], z[0], c[0]), (x[1], y[1], z[1], c[1]), (x[2], y[2], z[2], c[2]), (0, 0, 0, 1)))
        if matte:
            me = mesh(name, [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [(0, 1, 2, 3)], [(0, 0), (1, 0), (1, 1), (0, 1)], [self.mat("matte")])
            self.add(name + "~matte", me, m)
        pw, ph = w - 2 * matte, h - 2 * matte
        me = mesh(name, [(-pw / 2, -ph / 2, 0.0015), (pw / 2, -ph / 2, 0.0015), (pw / 2, ph / 2, 0.0015), (-pw / 2, ph / 2, 0.0015)], [(0, 1, 2, 3)], [(0, 0), (1, 0), (1, 1), (0, 1)], [self.mat("art:" + picture)])
        self.add(name, me, m)

    def art(self, n, it, part):
        """The carved panels become framed prints; long ones a triptych."""
        c, ax, half = boxes(part)[0]
        thin = int(np.argmin(half))
        nrm = np.array(ax[thin])
        room = it["room"]["outline"]
        if not inside(room, tuple((c + nrm * 0.3)[:2])):
            nrm = -nrm
        w = float(2 * max(half[i] for i in range(3) if i != thin and i != 2))
        h = float(2 * half[2])
        u = np.cross([0, 0, 1], nrm)
        face = c + nrm * (half[thin] + 0.004)
        self.print_(f"item:{it['i']}:art~print", face, u, nrm, w, h, {"living": "hills", "master": "dunes"}.get(it["style"], "arches"))

    def photos(self, n, it, part):
        pics = ("leaf", "arches", "dunes", "hills")
        for k, (c, ax, half) in enumerate(boxes(part)):
            thin = int(np.argmin(half))
            nrm = np.array(ax[thin])
            if not inside(it["room"]["outline"], tuple((c + nrm * 0.2)[:2])):
                nrm = -nrm
            w = float(2 * max(half[i] for i in range(3) if i != thin and i != 2))
            self.print_(f"item:{it['i']}:photos~{k}", c + nrm * (half[thin] + 0.002), np.cross([0, 0, 1], nrm), nrm, w, float(2 * half[2]), pics[k % 4], matte=0.018)

    # ---- the rooms themselves

    COVE = {"master", "b2", "b3", "living", "dining"}

    def cove(self, ri):
        return ri < len(self.d["rooms"]) and self.d["rooms"][ri]["style"] in self.COVE

    def ceilings(self):
        """
        A false ceiling round the edge of the main rooms, 11 cm down, with a strip of light
        hidden along its inner edge washing over the raised middle; downlights set in it.
        """
        drop, lip = 0.11, 0.035
        for ri, room in enumerate(self.d["rooms"]):
            if not self.cove(ri):
                continue
            xs, ys = zip(*room["outline"])
            x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
            b = min(0.62, min(x1 - x0, y1 - y0) * 0.2)
            z = self.ceil - drop
            a = (x0 + b, x1 - b, y0 + b, y1 - b)
            name = f"cove:{ri}"
            for k, (lo, hi) in enumerate((((x0, y0), (x1, a[2])), ((x0, a[3]), (x1, y1)), ((x0, a[2]), (a[0], a[3])), ((a[1], a[2]), (x1, a[3])))):
                self.block(f"{name}~{k}", (*lo, z), (*hi, z + 0.02), "ceiling")
            # The upstand that hides the strip, and the strip behind it.
            e = 0.012
            for k, (lo, hi) in enumerate((((a[0] - e, a[2] - e), (a[1] + e, a[2])), ((a[0] - e, a[3]), (a[1] + e, a[3] + e)), ((a[0] - e, a[2]), (a[0], a[3])), ((a[1], a[2]), (a[1] + e, a[3])))):
                self.block(f"{name}~lip{k}", (*lo, z), (*hi, z + lip), "ceiling")
            g = 0.05
            for k, (lo, hi) in enumerate((((a[0], a[2] - g - 0.012), (a[1], a[2] - g)), ((a[0], a[3] + g), (a[1], a[3] + g + 0.012)), ((a[0] - g - 0.012, a[2]), (a[0] - g, a[3])), ((a[1] + g, a[2]), (a[1] + g + 0.012, a[3])))):
                self.block(f"{name}~led{k}", (*lo, z + 0.021), (*hi, z + 0.027), "cove")
            # Downlights along the band.
            spots = []
            for ln, at in ((x1 - x0, lambda s: ((x0 + s, y0 + b / 2), (x0 + s, y1 - b / 2))), (y1 - y0, lambda s: ((x0 + b / 2, y0 + s), (x1 - b / 2, y0 + s)))):
                m = max(1, round((ln - b) / 1.35))
                for i in range(m + 1):
                    s = b / 2 + (ln - b) * i / m
                    for q in at(s):
                        if not any(math.dist(q, o) < 0.5 for o in spots):
                            spots.append(q)
            for k, (x, y) in enumerate(spots):
                self.downlight(f"{name}~spot{k}", x, y, z)

    def downlight(self, name, x, y, z):
        """A small recessed light: a white ring, a dark well and a bright disc inside."""
        seg = 32
        ring = [(math.cos(2 * math.pi * i / seg), math.sin(2 * math.pi * i / seg)) for i in range(seg)]
        rs = [(0.047, -0.001), (0.045, -0.004), (0.037, -0.004), (0.034, 0.012)]
        verts = [(c * r, s * r, h) for r, h in rs for c, s in ring]
        faces = [(k * seg + i, k * seg + (i + 1) % seg, (k + 1) * seg + (i + 1) % seg, (k + 1) * seg + i) for k in range(3) for i in range(seg)]
        self.add(name, mesh(name, verts, faces, None, [self.mat("spotRing")]), Matrix.Translation((x, y, z)))
        disc = [(c * 0.034, s * 0.034, 0) for c, s in ring]
        me = mesh(name, disc, [tuple(range(seg))[::-1]], None, [self.mat("lamp")])
        self.add(name + "~on", me, Matrix.Translation((x, y, z - 0.0015)))
        self.light("SPOT", name + "~l", Vector((x, y, z - 0.02)), None)

    MOULD = {"living", "dining", "hall", "foyer", "master", "b2", "b3"}

    def mouldings(self):
        """Raised rectangles in fine moulding on the plain walls, clear of doors and windows."""
        walls = 0
        for ri, room in enumerate(self.d["rooms"]):
            if room["style"] not in self.MOULD:
                continue
            for a, b in edges(room["outline"]):
                L = math.dist(a, b)
                if L < 0.8:
                    continue
                u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
                n = (-u[1], u[0])
                mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
                if not inside(room["outline"], (mid[0] + n[0] * 0.05, mid[1] + n[1] * 0.05)):
                    n = (-n[0], -n[1])
                # What the wall already carries: openings, and fitted pieces standing against it.
                taken = []
                for o in self.d["openings"]:
                    if seg_dist(o["a"], a, b) < 0.06 and seg_dist(o["b"], a, b) < 0.06:
                        s = sorted(((q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]) for q in (o["a"], o["b"]))
                        pad = 0.62 if o["kind"] in ("window", "slider") else 0.2
                        taken.append((s[0] - pad, s[1] + pad))
                for it in self.d["items"]:
                    # (bedroom 3's desk has its shelves and pin board on the wall above it)
                    if not (it["kind"] == "desk" and room["style"] == "b3") and it["kind"] not in ("wardrobe", "crockery", "tallCabinet", "tv", "fridge", "mirror", "mirrorTall", "mirrorArch", "photos", "shelf", "panel", "art", "bed", "dresser", "sconce", "mirrorOval"):
                        continue
                    cx, cy = it["centre"]
                    hx, hy = it["size"][0] / 2, it["size"][1] / 2
                    off = (cx - a[0]) * n[0] + (cy - a[1]) * n[1] - abs(n[0]) * hx - abs(n[1]) * hy
                    if abs(off) > 0.15 or it["room"] is not room:
                        continue
                    s = (cx - a[0]) * u[0] + (cy - a[1]) * u[1]
                    r = abs(u[0]) * hx + abs(u[1]) * hy
                    extra = {"tv": 0.5, "bed": 0.62, "dresser": 0.3}.get(it["kind"], 0.1)
                    taken.append((s - r - extra, s + r + extra))
                free = [(0.12, L - 0.12)]
                for t0, t1 in taken:
                    free = [q for f0, f1 in free for q in ((f0, min(f1, t0)), (max(f0, t1), f1)) if q[1] - q[0] > 0.01]
                for f0, f1 in free:
                    if f1 - f0 < 0.45:
                        continue
                    k = max(1, round((f1 - f0) / 1.0))
                    w = (f1 - f0 - 0.12 * (k - 1)) / k
                    for i in range(k):
                        s0 = f0 + i * (w + 0.12)
                        for z0, z1 in ((0.98, self.ceil - 0.24), (0.2, 0.86)):
                            self.moulding(f"mould:{ri}:{walls}", a, u, n, s0, s0 + w, z0, z1)
                            walls += 1

    def moulding(self, name, a, u, n, s0, s1, z0, z1):
        """One rectangle of moulding: a small profile run round it, mitred at the corners."""
        prof = [(0.0, 0.0), (0.004, 0.011), (0.011, 0.014), (0.017, 0.008), (0.024, 0.0)]
        verts, faces = [], []
        for inset, out in prof:
            for s, z in ((s0 + inset, z0 + inset), (s1 - inset, z0 + inset), (s1 - inset, z1 - inset), (s0 + inset, z1 - inset)):
                o = out + 0.012 + 0.024
                verts.append((a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o, z))
        for k in range(len(prof) - 1):
            for i in range(4):
                j = (i + 1) % 4
                faces.append((k * 4 + i, k * 4 + j, (k + 1) * 4 + j, (k + 1) * 4 + i))
        self.add(name, mesh(name, verts, faces, [(v[2] / FT, 0) for v in verts], [self.mat("paint")], smooth=False))

    def fans(self):
        for f in self.d.get("fans", []):
            self.place("ceiling_fan", f["at"], None, None, hang=self.ceil, turn=0.6, scale=0.86)


# ---------------------------------------------------------------- pictures


def pictures():
    """Four prints of our own making (cache/art): layered hills, dunes, arches and a leaf."""
    os.makedirs(ART, exist_ok=True)
    out = {}

    def rgb(h):
        return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])

    def save(name, a, w, h):
        path = os.path.join(ART, f"{name}.png")
        rng = np.random.default_rng(3)
        a = np.clip(a + rng.normal(0, 0.012, a.shape[:2])[..., None], 0, 1)
        im = bpy.data.images.new(name, w, h)
        px = np.ones((h, w, 4), dtype=np.float32)
        px[..., :3] = a[::-1]
        im.pixels.foreach_set(px.reshape(-1))
        im.filepath_raw = path
        im.file_format = "PNG"
        im.save()
        bpy.data.images.remove(im)
        out[name] = path

    names = ("hills", "dunes", "arches", "leaf")
    if all(os.path.exists(os.path.join(ART, f"{n}.png")) for n in names):
        return {n: os.path.join(ART, f"{n}.png") for n in names}

    def ridges(w, h, sky, layers, seed, sun=None):
        x = np.linspace(0, 1, w)
        yy = np.linspace(0, 1, h)[:, None]
        a = np.ones((h, w, 3)) * rgb(sky[0]) * (1 - yy[..., None]) + rgb(sky[1]) * yy[..., None]
        if sun:
            sx, sy, sr, col = sun
            d = np.hypot((np.linspace(0, 1, w)[None] - sx) * w / h, yy - sy)
            m = np.clip((sr - d) * h / 2, 0, 1)[..., None]
            a = a * (1 - m) + rgb(col) * m
        rng = np.random.default_rng(seed)
        for i, col in enumerate(layers):
            base = 0.42 + 0.5 * i / len(layers)
            y = base + sum(rng.uniform(0.02, 0.07) / k * np.sin(2 * math.pi * (k * x * rng.uniform(0.6, 1.3) + rng.uniform())) for k in (1, 2, 3.5))
            m = np.clip((yy - y[None]) * h / 1.5, 0, 1)[..., None]
            fade = np.clip((yy - y[None]) * 2.2, 0, 1)[..., None]
            c = rgb(col) * (1 - 0.35 * fade) + rgb(sky[1]) * 0.35 * fade
            a = a * (1 - m) + c * m
        return a

    save("hills", ridges(1500, 800, ("#efe6d6", "#e7cfae"), ("#c9c3a6", "#a9ad8b", "#7f8c6c", "#5c6b52", "#38483c"), 5, (0.68, 0.3, 0.13, "#d08a4e")), 1500, 800)
    save("dunes", ridges(1500, 800, ("#ece2d3", "#e6d2b8"), ("#dcc19c", "#cf9f73", "#b97a52", "#8d5640", "#4d3a35"), 11, (0.3, 0.28, 0.1, "#f6efe2")), 1500, 800)
    w, h = 900, 1100
    X, Y = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, h / w, h))
    a = np.ones((h, w, 3)) * rgb("#efe7da")
    for cx, r, col in ((0.40, 0.33, "#b8693f"), (0.40, 0.235, "#e2b98e"), (0.40, 0.14, "#6c7142"), (0.70, 0.2, "#33415c")):
        top = 0.52 if cx < 0.5 else 0.8
        ins = np.where(Y < top, np.hypot(X - cx, Y - top) < r, (np.abs(X - cx) < r) & (Y < 1.08))
        a = np.where(ins[..., None], rgb(col), a)
    save("arches", a, w, h)
    a = np.ones((h, w, 3)) * rgb("#f1ebdf")
    stem = np.abs(X - (0.5 + 0.05 * np.sin(Y * 3))) < 0.005
    a = np.where((stem & (Y > 0.18) & (Y < 1.12))[..., None], rgb("#4e6143"), a)
    for i in range(7):
        cy = 0.25 + i * 0.115
        for s in (-1, 1):
            ang = s * 0.75
            sx0 = 0.5 + 0.05 * math.sin(cy * 3)
            dx, dy = X - sx0, Y - cy
            u = dx * s * math.cos(0.6) - dy * math.sin(0.6)
            v = dx * s * math.sin(0.6) + dy * math.cos(0.6)
            ln = 0.27 * math.sin(math.pi * (i + 1.5) / 9)
            t = np.clip(u / ln, 0, 1)
            m = (u > 0) & (u < ln) & (np.abs(v) < 0.16 * ln * np.sin(math.pi * t) ** 0.8 * 1.5)
            a = np.where(m[..., None], rgb("#5f7551") if s > 0 else rgb("#7e9270"), a)
    save("leaf", a, w, h)
    return out
