"""
Building blocks for the stand-alone scenes (amenities.py, handle.py): materials, boxes and turned
shapes given in metres, planting, and Poly Haven models. Every mesh is made in place, so textures
follow the world's own metres and need no unwrapping.
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

import outside

HERE = os.path.dirname(os.path.abspath(__file__))
PH = os.path.join(HERE, "cache", "ph")
MAT = {}
_models = {}


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[k : k + 2], 16) / 255 for k in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def begin():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MAT.clear()
    _models.clear()
    return bpy.context.scene


# ---------------------------------------------------------------- materials


class Nodes:
    """Shorthand for one material's node tree."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.b = self.nt.nodes["Principled BSDF"]
        MAT[name] = self.mat

    def new(self, kind, **values):
        n = self.nt.nodes.new(f"ShaderNode{kind}")
        for k, v in values.items():
            setattr(n, k, v)
        return n

    def put(self, sock, v):
        if hasattr(v, "links"):
            self.nt.links.new(v, sock)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, c=None, clamp=False):
        n = self.new("Math", operation=op, use_clamp=clamp)
        for k, v in enumerate((a, b, c)):
            if v is not None:
                self.put(n.inputs[k], v)
        return n.outputs[0]

    def mix(self, a, b, f, how="MIX"):
        n = self.new("Mix", data_type="RGBA", blend_type=how)
        self.put(n.inputs[0], f)
        self.put(n.inputs[6], a)
        self.put(n.inputs[7], b)
        return n.outputs[2]

    def at(self, scale=1.0, turn=0.0):
        """The place in the world, in metres, times `scale` (one number, or one per axis)."""
        mp = self.new("Mapping")
        mp.inputs["Scale"].default_value = scale if isinstance(scale, tuple) else (scale,) * 3
        mp.inputs["Rotation"].default_value = (0, 0, turn)
        self.put(mp.inputs["Vector"], self.new("NewGeometry").outputs["Position"])
        return mp.outputs[0]

    def noise(self, scale, detail=4.0, stretch=(1, 1, 1)):
        n = self.new("TexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        self.put(n.inputs["Vector"], self.at(stretch))
        return n.outputs[0]

    def bump(self, height, strength=0.3, distance=0.01):
        n = self.new("Bump")
        n.inputs["Strength"].default_value = strength
        n.inputs["Distance"].default_value = distance
        self.put(n.inputs["Height"], height)
        self.put(self.b.inputs["Normal"], n.outputs[0])

    def set(self, **kw):
        for k, v in kw.items():
            self.put(self.b.inputs[k.replace("_", " ")], v)
        return self


def plain(name, color, rough=0.6, metal=0.0, drift=0.0, grain=0.0, **kw):
    """One colour. drift: how far its tone wanders; grain: fine relief."""
    m = Nodes(name)
    c = srgb(color)
    if drift:
        v = m.math("MULTIPLY_ADD", m.noise(0.9, 6), drift, 1 - drift / 2)
        m.set(Base_Color=m.mix(c, v, 1.0, "MULTIPLY"))
    else:
        m.set(Base_Color=c)
    m.set(Roughness=rough, Metallic=metal, **kw)
    if grain:
        m.bump(m.noise(60, 4), grain, 0.004)
    return m


def textured(name, ph, size, tint=None, sat=1.0, value=1.0, rough=(1.0, 0.0), relief=0.3, turn=0.0, even=False):
    """A Poly Haven texture laid from all sides, one repeat every `size` metres. even: only its
    light and shade, about white, for a tint to colour."""
    m = Nodes(name)
    vec = m.at(1 / size, turn)

    def image(short, colour):
        n = m.new("TexImage", projection="BOX", projection_blend=0.15)
        n.image = bpy.data.images.load(os.path.join(PH, "tex", ph, f"{short}.jpg"), check_existing=True)
        n.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        m.put(n.inputs["Vector"], vec)
        return n.outputs[0]

    col = image("diff", True)
    hs = m.new("HueSaturation")
    hs.inputs["Saturation"].default_value = sat
    hs.inputs["Value"].default_value = value
    m.put(hs.inputs["Color"], col)
    out = hs.outputs[0]
    if even:
        im = bpy.data.images.load(os.path.join(PH, "tex", ph, "diff.jpg"), check_existing=True)
        px = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        px = px.reshape(-1, 4)[::97, :3]
        mean = float((px.max(axis=1) ** 2.2).mean())
        g = m.new("RGBToBW")
        m.put(g.inputs[0], out)
        out = m.math("MULTIPLY_ADD", g.outputs[0], 0.55 / max(mean, 1e-3), 0.45)
    if tint:
        out = m.mix(out, srgb(tint), 1.0, "MULTIPLY")
    r = image("rough", False)
    m.set(Base_Color=out, Roughness=m.math("MULTIPLY_ADD", r, rough[0], rough[1], clamp=True))
    if relief:
        m.bump(r, relief, 0.004)
    return m


def tiles(name, color, w, d, joint=0.006, rough=0.4, vary=0.08, seam=0.55, offset=0.0, vein=0.0, turn=0.0):
    """Slabs w × d metres, each a shade of its own, with sunk joints; `vein` for marble."""
    m = Nodes(name)
    br = m.new("TexBrick", offset=offset, squash=1.0)
    for k, v in (("Scale", 1.0), ("Mortar Size", joint / 2), ("Mortar Smooth", 0.1), ("Brick Width", w), ("Row Height", d)):
        br.inputs[k].default_value = v
    c = srgb(color)
    br.inputs["Color1"].default_value = c
    br.inputs["Color2"].default_value = tuple(x * (1 - vary) for x in c[:3]) + (1,)
    br.inputs["Mortar"].default_value = tuple(x * seam for x in c[:3]) + (1,)
    m.put(br.inputs["Vector"], m.at(1.0, turn))
    col = br.outputs["Color"]
    cloud = m.math("MULTIPLY_ADD", m.noise(1.1, 8), 0.24, 0.88)
    col = m.mix(col, cloud, 1.0, "MULTIPLY")
    if vein:
        n = m.new("TexNoise")
        n.inputs["Scale"].default_value = 0.8
        n.inputs["Detail"].default_value = 12
        n.inputs["Distortion"].default_value = 1.6
        m.put(n.inputs["Vector"], m.at(1.0))
        line = m.math("SUBTRACT", 1.0, m.math("MULTIPLY", m.math("ABSOLUTE", m.math("SUBTRACT", n.outputs[0], 0.5)), 26), clamp=True)
        col = m.mix(col, m.math("SUBTRACT", 1.0, m.math("MULTIPLY", line, vein)), 1.0, "MULTIPLY")
    m.set(Base_Color=col, Roughness=m.math("MULTIPLY_ADD", m.noise(2.4, 6), rough * 0.5, rough * 0.75))
    m.bump(m.math("SUBTRACT", 1.0, br.outputs["Fac"]), 0.5, 0.003)
    return m


def fluted(name, ph, size, pitch, axis=0, **kw):
    """Timber with upright flutes `pitch` metres apart along the wall's axis (0 = x, 1 = y)."""
    m = textured(name, ph, size, relief=0, **kw)
    sep = m.new("SeparateXYZ")
    m.put(sep.inputs[0], m.at(1.0))
    s = m.math("ABSOLUTE", m.math("SINE", m.math("MULTIPLY", sep.outputs[axis], math.pi / pitch)))
    m.bump(m.math("POWER", s, 0.5), 0.9, 0.012)
    return m


def leaf(name, color, color2, through=0.35):
    """Leaves: two greens mixed from one to the next, letting some light through."""
    m = Nodes(name)
    r = m.new("NewGeometry").outputs["Random Per Island"]
    col = m.mix(srgb(color), srgb(color2), r)
    m.set(Base_Color=col, Roughness=0.5)
    tl = m.new("BsdfTranslucent")
    m.put(tl.inputs[0], m.mix(col, (0.9, 1.0, 0.45, 1), 0.35))
    mx = m.new("MixShader")
    mx.inputs[0].default_value = through
    m.nt.links.new(m.b.outputs[0], mx.inputs[1])
    m.nt.links.new(tl.outputs[0], mx.inputs[2])
    m.nt.links.new(mx.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    return m


def glow(name, color, strength, seen=None):
    """A lamp's face. seen: how bright it looks itself, if not as bright as the light it gives."""
    m = Nodes(name)
    em = m.new("Emission")
    em.inputs[0].default_value = srgb(color)
    k = strength
    if seen is not None:
        k = m.math("MULTIPLY_ADD", m.new("LightPath").outputs["Is Camera Ray"], seen - strength, strength)
    m.put(em.inputs[1], k)
    m.nt.links.new(em.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    return m


def pane(name, tint="#dfe9ea", ior=1.5):
    """Window glass: clear, a mirror at a glance, and no obstacle to light."""
    m = Nodes(name)
    tr, gl, mx = m.new("BsdfTransparent"), m.new("BsdfGlossy"), m.new("MixShader")
    tr.inputs[0].default_value = srgb(tint)
    gl.inputs["Roughness"].default_value = 0.0
    fr = m.new("Fresnel")
    # (The far face of a pane is no mirror from inside: the light has not bent on the way.)
    m.put(fr.inputs[0], m.math("MULTIPLY_ADD", m.new("NewGeometry").outputs["Backfacing"], 1 / ior - ior, ior))
    lp = m.new("LightPath")
    m.put(mx.inputs[0], m.math("MULTIPLY", fr.outputs[0], m.math("SUBTRACT", 1.0, lp.outputs["Is Shadow Ray"])))
    m.nt.links.new(tr.outputs[0], mx.inputs[1])
    m.nt.links.new(gl.outputs[0], mx.inputs[2])
    m.nt.links.new(mx.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    return m


def water(name, tint="#d8f3f3", chop=0.12):
    """Still water with a light breeze on it; what lies below shows through."""
    m = Nodes(name)
    m.set(Base_Color=srgb(tint), Roughness=0.0, IOR=1.33, Transmission_Weight=1.0)
    h = m.math("ADD", m.noise(1.7, 2, (1, 0.7, 1)), m.math("MULTIPLY", m.noise(6.5, 2, (1, 0.6, 1)), 0.3))
    m.bump(h, chop, 0.08)
    tr, mx = m.new("BsdfTransparent"), m.new("MixShader")
    tr.inputs[0].default_value = srgb(tint)
    m.put(mx.inputs[0], m.new("LightPath").outputs["Is Shadow Ray"])
    m.nt.links.new(m.b.outputs[0], mx.inputs[1])
    m.nt.links.new(tr.outputs[0], mx.inputs[2])
    m.nt.links.new(mx.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    return m


# ---------------------------------------------------------------- shapes


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def mesh(name, verts, faces, material, smooth=False, bevel=0.0, seg=2):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.materials.append(MAT[material])
    me.update()
    if smooth:
        me.shade_smooth()
    ob = link(bpy.data.objects.new(name, me))
    if bevel:
        b = ob.modifiers.new("bevel", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, seg, "ANGLE"
        if smooth:
            ob.modifiers.new("normals", "WEIGHTED_NORMAL").keep_sharp = True
    return ob


CUBE = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def box(material, x0, x1, y0, y1, z0, z1, bevel=0.004, soft=False, turn=None):
    """turn: (matrix) applied to the finished box."""
    v = [(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    if turn is not None:
        v = [turn @ Vector(p) for p in v]
    return mesh(material, v, CUBE, material, smooth=soft, bevel=bevel, seg=5 if soft else 2)


def spin(at, angle, axis="Z"):
    """Turn about a point (degrees)."""
    p = Vector(at)
    return Matrix.Translation(p) @ Matrix.Rotation(math.radians(angle), 4, axis) @ Matrix.Translation(-p)


def lathe(material, at, profile, seg=64, smooth=True, turn=None):
    """A shape turned from (radius, height) points."""
    v, f = [], []
    for r, z in profile:
        v += [(at[0] + r * math.cos(a), at[1] + r * math.sin(a), at[2] + z) for a in np.linspace(0, 2 * math.pi, seg + 1)[:-1]]
    for i in range(len(profile) - 1):
        for j in range(seg):
            k = (j + 1) % seg
            f.append((i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j))
    for i, flip in ((0, True), (len(profile) - 1, False)):
        if profile[i][0] > 1e-6:
            c = [i * seg + j for j in range(seg)]
            f.append(c[::-1] if flip else c)
    if turn is not None:
        v = [turn @ Vector(p) for p in v]
    ob = mesh(material, v, f, material, smooth=smooth)
    if smooth:
        ob.modifiers.new("edges", "EDGE_SPLIT").split_angle = math.radians(35)
    return ob


def rod(material, a, b, r, seg=16):
    """A round bar from a to b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return lathe(material, (0, 0, 0), [(r, 0), (r, d.length)], seg, turn=Matrix.Translation(a) @ q)


def tube(material, points, r, closed=False, flat=None):
    """A bar bent through points."""
    cu = bpy.data.curves.new(material, "CURVE")
    cu.dimensions = "3D"
    s = cu.splines.new("NURBS" if len(points) > 3 else "POLY")
    s.points.add(len(points) - 1)
    for p, q in zip(s.points, points):
        p.co = (*q, 1)
    s.use_cyclic_u = closed
    s.use_endpoint_u = not closed
    s.order_u = 3
    cu.bevel_depth, cu.bevel_resolution = r, 5
    cu.materials.append(MAT[material])
    return link(bpy.data.objects.new(material, cu))


def ring(material, at, radius, r):
    return tube(material, [(at[0] + radius * math.cos(a), at[1] + radius * math.sin(a), at[2]) for a in np.linspace(0, 2 * math.pi, 33)[:-1]], r, closed=True)


def quads(name, q, material, smooth=False):
    """Many separate four-sided faces at once: q is (n, 4, 3)."""
    q = np.asarray(q, dtype=np.float32)
    n = len(q)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n * 4)
    me.vertices.foreach_set("co", q.reshape(-1))
    me.loops.add(n * 4)
    me.loops.foreach_set("vertex_index", np.arange(n * 4, dtype=np.int32))
    me.polygons.add(n)
    me.polygons.foreach_set("loop_start", np.arange(0, n * 4, 4, dtype=np.int32))
    me.materials.append(MAT[material])
    me.update(calc_edges=True)
    return me


# ---------------------------------------------------------------- planting


def hedge(material, x0, x1, y0, y1, z0, z1, rnd, density=900, size=0.045, turn=None):
    """A clipped hedge: leaves thick over a dark box."""
    m = 0.05
    box("soil", x0 + m, x1 - m, y0 + m, y1 - m, z0, z1 - m, 0, turn=turn)
    faces = [((x0, y0, z1), (x1 - x0, 0, 0), (0, y1 - y0, 0)), ((x0, y0, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0)), ((x0, y1, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0)), ((x0, y0, z0), (0, y1 - y0, 0), (0, 0, z1 - z0)), ((x1, y0, z0), (0, y1 - y0, 0), (0, 0, z1 - z0))]
    out = []
    for o, u, v in faces:
        o, u, v = map(np.array, (o, u, v))
        n = int(np.linalg.norm(u) * np.linalg.norm(v) * density) + 1
        p = o + rnd.random((n, 1)) * u + rnd.random((n, 1)) * v + rnd.normal(0, 0.022, (n, 3))
        out.append(scraps(p, rnd, size))
    ob = link(bpy.data.objects.new("hedge", quads("hedge", np.concatenate(out), material)))
    if turn is not None:
        ob.matrix_world = turn
    return ob


def scraps(p, rnd, size):
    """A leaf at each point, facing anywhere."""
    n = len(p)
    a = rnd.normal(0, 1, (n, 3)) + np.array([0, 0, 0.5])
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(a, rnd.normal(0, 1, (n, 3)))
    b /= np.linalg.norm(b, axis=1, keepdims=True) + 1e-9
    s = size * rnd.uniform(0.6, 1.3, (n, 1))
    return np.stack([p - a * s, p + b * s * 0.45, p + a * s, p - b * s * 0.45], axis=1)


def lawn(material, inside, x0, x1, y0, y1, rnd, near=12.0, height=0.05, z=0.0, patch=0.5, blades=420):
    """Mown grass: a few patches of blades laid all over, thinner far away. inside(x, y) says where."""
    kinds = []
    for k in range(6):
        p = np.stack([rnd.uniform(0, patch, blades), rnd.uniform(0, patch, blades), np.zeros(blades)], 1)
        a = rnd.uniform(0, 2 * math.pi, blades)
        w = np.stack([np.cos(a), np.sin(a), np.zeros(blades)], 1) * 0.0035
        h = np.stack([rnd.normal(0, 0.018, blades), rnd.normal(0, 0.018, blades), height * rnd.uniform(0.6, 1.25, blades)], 1)
        kinds.append(quads(f"grass{k}", np.stack([p - w, p + w, p + h + w * 0.25, p + h - w * 0.25], 1), material))
    n = 0
    for i in range(int((x1 - x0) / patch)):
        for j in range(int((y1 - y0) / patch)):
            x, y = x0 + i * patch, y0 + j * patch
            c = (x + patch / 2, y + patch / 2)
            if not all(inside(x + dx, y + dy) for dx in (0, patch) for dy in (0, patch)):
                continue
            far = math.hypot(*c)
            if far > near and rnd.random() > (near / far) ** 1.2:
                continue
            ob = link(bpy.data.objects.new("grass", kinds[int(rnd.integers(6))]))
            t = int(rnd.integers(4)) * math.pi / 2
            ob.matrix_world = Matrix.Translation((c[0], c[1], z)) @ Matrix.Rotation(t, 4, "Z") @ Matrix.Diagonal((1, 1, 1 + 0.02 * far, 1)) @ Matrix.Translation((-patch / 2, -patch / 2, 0))
            n += 1
    return n


def palm(at, h, seed, spread=1.0):
    """A date palm: a ringed trunk, and arching fronds with narrow leaflets."""
    rnd = np.random.default_rng(seed)
    lean = rnd.uniform(-0.05, 0.05, 2)
    at = np.array(at, dtype=float)
    prof, cent = [], []
    for k in range(61):
        t = k / 60
        r = 0.19 * (1 - 0.3 * t) + 0.1 * math.exp(-t * 22) + (0.016 if k % 2 else 0) + 0.07 * max(0, t - 0.9) * 10
        cent.append(at + np.array([lean[0] * h * t * t, lean[1] * h * t * t, h * t]))
        prof.append(r)
    v, f, seg = [], [], 14
    for c, r in zip(cent, prof):
        v += [(c[0] + r * math.cos(a), c[1] + r * math.sin(a), c[2]) for a in np.linspace(0, 2 * math.pi, seg + 1)[:-1]]
    for i in range(60):
        f += [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for j in range(seg)]
    mesh("trunk", v, f, "trunk", smooth=True)
    top = cent[-1]
    q = []
    for k in range(34):
        az = k * 2.39996 + rnd.uniform(-0.2, 0.2)
        rise = 1.35 - 1.75 * (k / 34) ** 0.9 + rnd.uniform(-0.1, 0.1)
        ln = spread * rnd.uniform(2.3, 3.0)
        out, side, up = np.array([math.cos(az), math.sin(az), 0]), np.array([-math.sin(az), math.cos(az), 0]), np.array([0, 0, 1.0])
        N = 46
        pts, tan = [top], []
        for i in range(N):
            t = i / N
            ang = rise - (1.25 + 0.3 * rnd.random()) * t * t - 0.25 * t
            d = out * math.cos(ang) + up * math.sin(ang)
            tan.append(d)
            pts.append(pts[-1] + d * ln / N)
        for i in range(2, N):
            t = i / N
            w = 0.62 * spread * math.sin(math.pi * min(1, 0.14 + 0.84 * t)) ** 0.6
            nrm = np.cross(side, tan[i])
            for s in (-1, 1):
                d = side * s * 0.8 + tan[i] * 0.62 + nrm * 0.28 + rnd.normal(0, 0.06, 3)
                b, tip = pts[i], pts[i] + d * w + np.array([0, 0, -0.16 * w])
                mid = b + d * w * 0.5 + np.array([0, 0, 0.015])
                e = tan[i] * 0.017 * spread
                q += [np.stack([b - e * 0.5, b + e * 0.5, mid + e, mid - e]), np.stack([mid - e, mid + e, tip + e * 0.1, tip - e * 0.1])]
        r = 0.02 * spread
        for i in range(N - 4):
            q.append(np.stack([pts[i] - side * r * (1 - i / N), pts[i] + side * r * (1 - i / N), pts[i + 1] + side * r * (1 - i / N), pts[i + 1] - side * r * (1 - i / N)]))
    link(bpy.data.objects.new("fronds", quads("fronds", np.array(q), "frond")))


# ---------------------------------------------------------------- models, pictures and light


def model(name, at, turn=0.0, scale=1.0, pick=None, tilt=None):
    """A Poly Haven model standing at a point; pick: which of its objects (names containing it)."""
    if name not in _models:
        path = os.path.join(PH, "models", name, f"{name}.blend")
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = list(src.objects)
        _models[name] = [o for o in dst.objects if o is not None and o.type == "MESH" and not any(f"LOD{k}" in o.name for k in (1, 2, 3))]
        for o in _models[name]:
            o["base"] = [x for row in (Matrix.LocRotScale(o.location, o.rotation_euler if o.rotation_mode != "QUATERNION" else o.rotation_quaternion, o.scale)) for x in row]
    obs = [o for o in _models[name] if pick is None or pick in o.name]
    if not obs:
        raise ValueError(f"{name}: nothing named {pick} among {[o.name for o in _models[name]]}")
    base = [Matrix([o["base"][i : i + 4] for i in (0, 4, 8, 12)]) for o in obs]
    pts = [b @ Vector(c) for o, b in zip(obs, base) for c in o.bound_box]
    lo = [min(p[k] for p in pts) for k in range(3)]
    hi = [max(p[k] for p in pts) for k in range(3)]
    put = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Scale(scale, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    made = []
    for o, b in zip(obs, base):
        c = o.copy()
        c.parent = None
        link(c)
        c.matrix_world = put @ b
        made.append(c)
    return made


def card(path, x, y, z, width, turn=0.0, light=1.0):
    """A picture with a clear background standing upright far off (our own towers), seen only by
    the camera and in reflections. z: its foot."""
    m = Nodes(f"card {os.path.basename(path)}")
    im = bpy.data.images.load(path, check_existing=True)
    t = m.new("TexImage")
    t.image = im
    m.put(t.inputs[0], m.new("TexCoord").outputs["UV"])
    em, tr, mx = m.new("Emission"), m.new("BsdfTransparent"), m.new("MixShader")
    m.put(em.inputs[0], t.outputs[0])
    em.inputs[1].default_value = light
    m.put(mx.inputs[0], t.outputs[1])
    m.nt.links.new(tr.outputs[0], mx.inputs[1])
    m.nt.links.new(em.outputs[0], mx.inputs[2])
    m.nt.links.new(mx.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    h = width * im.size[1] / im.size[0]
    ob = mesh("card", [(-width / 2, 0, 0), (width / 2, 0, 0), (width / 2, 0, h), (-width / 2, 0, h)], [(0, 1, 2, 3)], m.mat.name)
    uv = ob.data.uv_layers.new()
    for l, c in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l.uv = c
    ob.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    ob.visible_diffuse = ob.visible_shadow = False
    return ob


def lamp(kind, at, power, color="#ffd9a8", size=0.1, to=None, spot=100, wide=None):
    ld = bpy.data.lights.new("lamp", kind)
    ld.energy, ld.color = power, srgb(color)[:3]
    if kind == "AREA":
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = size, wide or size
    elif kind == "SUN":
        ld.angle = math.radians(size)
    else:
        ld.shadow_soft_size = size
    if kind == "SPOT":
        ld.spot_size, ld.spot_blend = math.radians(spot), 0.8
    ob = link(bpy.data.objects.new("lamp", ld))
    ob.location = at
    if to is not None:
        ob.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = False
    return ob


def freshen(name, value=2.7, sat=1.1, through=0.3):
    """A model's leaves, lighter and with the light coming through them (the scans are dark)."""
    for mat in {sl.material for o in _models[name] for sl in o.material_slots if sl.material}:
        if mat.get("fresh") or not any(w in mat.name.lower() for w in ("leaf", "leaves")):
            continue
        mat["fresh"] = 1
        nt = mat.node_tree
        # Some come with a leaf shader of their own, light through the leaf included.
        for g in [n for n in nt.nodes if n.type == "GROUP" and "Diffuse" in n.inputs and n.inputs["Diffuse"].links]:
            hs = nt.nodes.new("ShaderNodeHueSaturation")
            hs.inputs["Value"].default_value, hs.inputs["Saturation"].default_value = value, sat
            nt.links.new(g.inputs["Diffuse"].links[0].from_socket, hs.inputs["Color"])
            nt.links.new(hs.outputs[0], g.inputs["Diffuse"])
        for b in [n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"]:
            ln = b.inputs["Base Color"].links
            if not ln:
                continue
            hs = nt.nodes.new("ShaderNodeHueSaturation")
            hs.inputs["Value"].default_value, hs.inputs["Saturation"].default_value = value, sat
            nt.links.new(ln[0].from_socket, hs.inputs["Color"])
            nt.links.new(hs.outputs[0], b.inputs["Base Color"])
            tl, mx = nt.nodes.new("ShaderNodeBsdfTranslucent"), nt.nodes.new("ShaderNodeMixShader")
            nt.links.new(hs.outputs[0], tl.inputs[0])
            mx.inputs[0].default_value = through
            to = [l.to_socket for l in b.outputs[0].links]
            nt.links.new(b.outputs[0], mx.inputs[1])
            nt.links.new(tl.outputs[0], mx.inputs[2])
            for sock in to:
                nt.links.new(mx.outputs[0], sock)


def camera(at, to, lens=24.0, focus=None, fstop=5.6, shift=0.0):
    """to: looked at level (upright lines stay upright); shift moves the picture up or down."""
    cd = bpy.data.cameras.new("view")
    cd.lens, cd.clip_end, cd.clip_start = lens, 2000, 0.05
    cd.shift_y = shift
    ob = link(bpy.data.objects.new("view", cd))
    ob.location = at
    d = Vector(to) - Vector(at)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    if focus:
        cd.dof.use_dof = True
        cd.dof.focus_distance, cd.dof.aperture_fstop = focus, fstop
    bpy.context.scene.camera = ob
    return ob


def shoot(path, w, h, samples, exposure=0.0, kelvin=6500, clear=False, border=None):
    s = bpy.context.scene
    cy = outside.cycles(s, samples)
    cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces = 8, 4, 4
    cy.transmission_bounces, cy.transparent_max_bounces = 8, 24
    cy.sample_clamp_indirect = 6.0
    cy.caustics_reflective = cy.caustics_refractive = False
    outside.look(s)
    s.view_settings.exposure = exposure
    s.view_settings.use_white_balance = True
    s.view_settings.white_balance_temperature = kelvin
    s.render.film_transparent = clear
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA" if clear else "RGB"
    s.render.filepath = path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.render.render(write_still=True)
