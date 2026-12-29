"""
Builds a home in Blender from tools/render/cache/<type>.json (written by export-home.ts),
dresses it with real materials (Poly Haven textures, fetched by fetch_assets.py), lights it
with daylight and its own lamps, and renders each room's doorway view as a partial
panorama: the span the walkthrough lets you turn through, centred on the way into the room.
The view through clear glass is left transparent: the walk-through fills it by floor (sky.py).

The furnishing (bed linen, cushions, curtains, ceilings, pictures) is done by dress.py, and the
photographic finish (surface variation, water, lens, bloom) by finish.py.

Each room also gets a small all-round render from the same spot (<slug>.all.png), which the
walk between rooms lays over the 3D home where the main render doesn't reach.

    blender -b --factory-startup --python tools/render/scene.py -- 3bhk [slug ...]
        [--samples 48] [--ppd 16] [--keep 1] [--fill 0] [--save scene.blend]

Renders go to tools/render/cache/out/<type>/<slug>.png and <slug>.all.png.
"""
import bpy
import json
import math
import os
import struct
import sys
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dress  # noqa: E402
import finish  # noqa: E402
import outside  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
PH = os.path.join(CACHE, "ph")
FT = 0.3048
EYE = 5.0 * FT

# ---------------------------------------------------------------- arguments

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
# Defaults are the final quality. How far each room reaches round, up and down comes with its view
# (apps/web/src/features/unit/walk.ts: SPAN, LAT).
# --keep 1 skips rooms already rendered at this size (to carry on after an interruption).
opts = {"samples": 48, "ppd": 16.0, "save": None, "keep": "0", "fill": "1", "fillppd": 4.0, "fillsamples": 24}
rest = []
i = 0
while i < len(argv):
    a = argv[i]
    if a.startswith("--"):
        opts[a[2:]] = argv[i + 1]
        i += 2
    else:
        rest.append(a)
        i += 1
TYPE = rest[0] if rest else "3bhk"
ONLY = set(rest[1:])
SAMPLES = int(opts["samples"])
PPD = float(opts["ppd"])
KEEP = opts["keep"] not in ("0", "false", "no")
FILL = opts["fill"] not in ("0", "false", "no")

data = json.load(open(os.path.join(CACHE, f"{TYPE}.json")))

# ---------------------------------------------------------------- scene

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[k : k + 2], 16) / 255 for k in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


# ---------------------------------------------------------------- material kit


class M:
    """A node-tree helper around one material."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self.out = self.node("ShaderNodeOutputMaterial", (900, 0))
        self.bsdf = self.node("ShaderNodeBsdfPrincipled", (500, 0))
        self.link(self.bsdf.outputs[0], self.out.inputs["Surface"])
        self.uv = self.node("ShaderNodeTexCoord", (-900, 0)).outputs["UV"]
        self.normal = None

    def node(self, t, loc=(0, 0)):
        n = self.nt.nodes.new(t)
        n.location = loc
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def set(self, **kw):
        names = {
            "color": "Base Color",
            "rough": "Roughness",
            "metal": "Metallic",
            "ior": "IOR",
            "trans": "Transmission Weight",
            "sheen": "Sheen Weight",
            "coat": "Coat Weight",
            "sss": "Subsurface Weight",
            "emit": "Emission Color",
            "emit_k": "Emission Strength",
            "alpha": "Alpha",
            "spec": "Specular IOR Level",
        }
        for k, v in kw.items():
            sock = self.bsdf.inputs[names[k]]
            if hasattr(v, "is_linked") or hasattr(v, "links"):
                self.link(v, sock)
            else:
                sock.default_value = v
        return self

    def scaled_uv(self, tile, rot=0.0):
        """UV in feet scaled so one texture repeat covers `tile` feet."""
        mp = self.node("ShaderNodeMapping", (-700, 0))
        mp.inputs["Scale"].default_value = (1 / tile, 1 / tile, 1)
        mp.inputs["Rotation"].default_value = (0, 0, rot)
        self.link(self.uv, mp.inputs["Vector"])
        return mp.outputs[0]

    def image(self, path, vec, color=True, loc=(-400, 0)):
        n = self.node("ShaderNodeTexImage", loc)
        n.image = bpy.data.images.load(path, check_existing=True)
        n.image.colorspace_settings.name = "sRGB" if color else "Non-Color"
        n.interpolation = "Cubic" if color else "Linear"
        self.link(vec, n.inputs["Vector"])
        return n.outputs["Color"]

    def math(self, op, a, b=None, loc=(0, 0)):
        n = self.node("ShaderNodeMath", loc)
        n.operation = op
        for k, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                self.link(v, n.inputs[k])
        return n.outputs[0]

    def mix(self, a, b, fac, blend="MIX", loc=(0, 0)):
        n = self.node("ShaderNodeMix", loc)
        n.data_type = "RGBA"
        n.blend_type = blend
        for sock, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
            if isinstance(v, (int, float)):
                sock.default_value = v
            elif isinstance(v, tuple):
                sock.default_value = v
            else:
                self.link(v, sock)
        return n.outputs[2]

    def normal_map(self, path, vec, strength=1.0):
        c = self.image(path, vec, color=False, loc=(-400, -400))
        nm = self.node("ShaderNodeNormalMap", (100, -400))
        nm.inputs["Strength"].default_value = strength
        self.link(c, nm.inputs["Color"])
        self.normal = nm.outputs["Normal"]
        return self.normal

    def bump(self, height, strength=0.3, distance=0.01):
        b = self.node("ShaderNodeBump", (250, -300))
        b.inputs["Strength"].default_value = strength
        b.inputs["Distance"].default_value = distance
        self.link(height, b.inputs["Height"])
        if self.normal is not None:
            self.link(self.normal, b.inputs["Normal"])
        self.normal = b.outputs["Normal"]
        return self.normal

    def bevel(self, radius):
        b = self.node("ShaderNodeBevel", (320, -500))
        b.samples = 4
        b.inputs["Radius"].default_value = radius
        if self.normal is not None:
            self.link(self.normal, b.inputs["Normal"])
        self.normal = b.outputs["Normal"]
        return self.normal

    def finish(self):
        if self.normal is not None:
            self.link(self.normal, self.bsdf.inputs["Normal"])
        return self.mat

    def see_through_shadows(self, amount=1.0):
        """Lets sunlight pass (glass, sheer fabric) without caustic noise."""
        lp = self.node("ShaderNodeLightPath", (500, 400))
        tr = self.node("ShaderNodeBsdfTransparent", (500, 250))
        mx = self.node("ShaderNodeMixShader", (750, 150))
        f = self.math("MULTIPLY", lp.outputs["Is Shadow Ray"], amount, loc=(650, 400))
        self.link(f, mx.inputs[0])
        self.link(self.bsdf.outputs[0], mx.inputs[1])
        self.link(tr.outputs[0], mx.inputs[2])
        self.link(mx.outputs[0], self.out.inputs["Surface"])


def tex(name, short):
    return os.path.join(PH, "tex", name, f"{short}.jpg")


def textured(name, ph, tile, tint=None, rough_mul=1.0, rough_add=0.0, nstr=1.0, bevel=0.0, sheen=0.0, sat=1.0, value=1.0):
    """A Poly Haven texture set, optionally recoloured (tint replaces its hue, keeps its grain)."""
    m = M(name)
    vec = m.scaled_uv(tile)
    col = m.image(tex(ph, "diff"), vec)
    if tint is not None:
        hsv = m.node("ShaderNodeSeparateColor", (-150, 200))
        hsv.mode = "HSV"
        m.link(col, hsv.inputs[0])
        grain = m.math("MULTIPLY", hsv.outputs[2], 1 / 0.55, loc=(0, 250))
        col = m.mix(tint, grain, 1.0, blend="MULTIPLY", loc=(150, 200))
    elif sat != 1.0 or value != 1.0:
        hs = m.node("ShaderNodeHueSaturation", (-150, 200))
        hs.inputs["Saturation"].default_value = sat
        hs.inputs["Value"].default_value = value
        m.link(col, hs.inputs["Color"])
        col = hs.outputs[0]
    m.set(color=col)
    r = m.image(tex(ph, "rough"), vec, color=False, loc=(-400, -200))
    r = m.math("MULTIPLY_ADD", r, rough_mul, loc=(150, -150))
    m.nt.nodes[-1].inputs[2].default_value = rough_add
    m.set(rough=r)
    m.normal_map(tex(ph, "nor"), vec, nstr)
    if bevel:
        m.bevel(bevel)
    if sheen:
        m.set(sheen=sheen)
    return m


def painted(name, color, rough, nstr=0.08):
    """Emulsion on plaster: a flat colour with only the faintest trowel texture."""
    m = M(name)
    m.set(color=srgb(color), rough=rough)
    m.normal_map(tex("white_plaster_02", "nor"), m.scaled_uv(5.0), nstr)
    return m


def plain(name, color, rough=0.5, metal=0.0, bevel=0.0, **kw):
    m = M(name)
    m.set(color=srgb(color), rough=rough, metal=metal, **kw)
    if bevel:
        m.bevel(bevel)
    return m


def tiles(name, w, h, color, grout, rough, jitter=0.06, gap=0.01, noise=0.0, bevel_tiles=0.0, vein=0.0, offset=0.0):
    """Tiles laid w × h feet (UV in feet) with thin grout and a little variation tile to tile."""
    m = M(name)
    br = m.node("ShaderNodeTexBrick", (-500, 100))
    br.offset = offset
    br.squash = 1.0
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Mortar Size"].default_value = gap
    br.inputs["Mortar Smooth"].default_value = 0.2
    br.inputs["Brick Width"].default_value = w
    br.inputs["Row Height"].default_value = h
    br.inputs["Color1"].default_value = srgb(color)
    c2 = [min(1, x * (1 - jitter)) for x in srgb(color)[:3]] + [1]
    br.inputs["Color2"].default_value = c2
    br.inputs["Mortar"].default_value = srgb(grout)
    m.link(m.uv, br.inputs["Vector"])
    col = br.outputs["Color"]
    if vein:
        nz = m.node("ShaderNodeTexNoise", (-500, -150))
        nz.inputs["Scale"].default_value = 1.6
        nz.inputs["Detail"].default_value = 12
        nz.inputs["Distortion"].default_value = 1.5
        m.link(m.uv, nz.inputs["Vector"])
        ramp = m.node("ShaderNodeValToRGB", (-250, -150))
        ramp.color_ramp.elements[0].position = 0.45
        ramp.color_ramp.elements[0].color = (1, 1, 1, 1)
        ramp.color_ramp.elements[1].position = 0.62
        ramp.color_ramp.elements[1].color = (1 - vein, 1 - vein, 1 - vein, 1)
        m.link(nz.outputs[0], ramp.inputs[0])
        col = m.mix(col, ramp.outputs[0], 1.0, blend="MULTIPLY", loc=(0, 0))
    m.set(color=col, rough=rough)
    # Grout sits a touch lower and rougher.
    m.bump(m.math("SUBTRACT", 1.0, br.outputs["Fac"], loc=(0, -300)), strength=0.25, distance=0.004)
    if noise:
        nz2 = m.node("ShaderNodeTexNoise", (-500, -450))
        nz2.inputs["Scale"].default_value = 3.0
        m.link(m.uv, nz2.inputs["Vector"])
        m.bump(nz2.outputs[0], strength=noise, distance=0.002)
    return m


def fluted(name, base, pitch=0.11, depth=0.6):
    """Walnut (or a colour) with vertical flutes `pitch` feet apart (u runs along the wall)."""
    if base is None:
        m = textured(name, "walnut_veneer", 2.5, rough_mul=0.5, rough_add=0.2, nstr=0.3, sat=0.9, value=0.53)
    else:
        m = textured(name, "walnut_veneer", 3.0, tint=base, rough_mul=0.8, nstr=0.4)
    sep = m.node("ShaderNodeSeparateXYZ", (-700, -600))
    m.link(m.uv, sep.inputs[0])
    s = m.math("MULTIPLY", sep.outputs[0], 2 * math.pi / pitch, loc=(-500, -600))
    s = m.math("SINE", s, loc=(-350, -600))
    s = m.math("ABSOLUTE", s, loc=(-200, -600))
    s = m.math("POWER", s, 0.5, loc=(-50, -600))
    m.bump(s, strength=depth, distance=0.006)
    return m


def weave(name, color, scale=0.08, holes="#5a4228"):
    """Cane: a woven grid of strands with small open holes."""
    m = M(name)
    sep = m.node("ShaderNodeSeparateXYZ", (-800, 0))
    m.link(m.uv, sep.inputs[0])
    k = 2 * math.pi / scale
    su = m.math("SINE", m.math("MULTIPLY", sep.outputs[0], k, loc=(-650, 100)), loc=(-500, 100))
    sv = m.math("SINE", m.math("MULTIPLY", sep.outputs[1], k, loc=(-650, -100)), loc=(-500, -100))
    a = m.math("ABSOLUTE", su, loc=(-350, 100))
    b = m.math("ABSOLUTE", sv, loc=(-350, -100))
    strand = m.math("MAXIMUM", a, b, loc=(-200, 0))
    hole = m.math("LESS_THAN", strand, 0.35, loc=(-50, -150))
    col = m.mix(srgb(color), srgb(holes), hole, loc=(100, 100))
    m.set(color=col, rough=0.6)
    m.bump(strand, strength=0.5, distance=0.004)
    m.bevel(0.004)
    return m


def fabric(name, color, ph="rough_linen", tile=1.2, nstr=0.8, bevel=0.025, sheen=0.4, rough=0.85):
    m = M(name)
    vec = m.scaled_uv(tile)
    g = m.image(tex(ph, "diff"), vec)
    hsv = m.node("ShaderNodeSeparateColor", (-150, 200))
    hsv.mode = "HSV"
    m.link(g, hsv.inputs[0])
    grain = m.math("MULTIPLY_ADD", hsv.outputs[2], 0.5, loc=(0, 250))
    m.nt.nodes[-1].inputs[2].default_value = 0.72
    col = m.mix(srgb(color), grain, 1.0, blend="MULTIPLY", loc=(150, 200))
    m.set(color=col, rough=rough, sheen=sheen)
    m.normal_map(tex(ph, "nor"), vec, nstr)
    if bevel:
        m.bevel(bevel)
    return m


def glow(name, color, strength):
    m = M(name)
    m.nt.nodes.remove(m.bsdf)
    em = m.node("ShaderNodeEmission", (500, 0))
    em.inputs["Color"].default_value = srgb(color)
    em.inputs["Strength"].default_value = strength
    m.link(em.outputs[0], m.out.inputs["Surface"])
    return m


def glass(name, color="#f4f8f8", rough=0.0, tint=None, shadow=1.0):
    m = M(name)
    m.set(color=srgb(tint or color), rough=rough, trans=1.0, ior=1.45)
    m.see_through_shadows(shadow)
    return m


def rug(name, base, line, depth):
    """Dense woven pile with a soft fleck, and two fine border lines running round it."""
    m = M(name)
    vec = m.scaled_uv(1.1)
    g = m.image(tex("curly_teddy_natural", "diff"), vec)
    hsv = m.node("ShaderNodeSeparateColor", (-150, 200))
    hsv.mode = "HSV"
    m.link(g, hsv.inputs[0])
    grain = m.math("MULTIPLY_ADD", hsv.outputs[2], 0.7, loc=(0, 250))
    m.nt.nodes[-1].inputs[2].default_value = 0.5
    # How near the edge, whatever the rug's size: 0 at the rim, 0.5 in the middle.
    sep = m.node("ShaderNodeSeparateXYZ", (-700, 500))
    m.link(m.node("ShaderNodeTexCoord", (-900, 500)).outputs["Generated"], sep.inputs[0])
    near = [m.math("SUBTRACT", 0.5, m.math("ABSOLUTE", m.math("SUBTRACT", sep.outputs[k], 0.5, loc=(-550, 500 - 90 * k)), loc=(-450, 500 - 90 * k)), loc=(-350, 500 - 90 * k)) for k in (0, 1)]
    edge = m.math("MINIMUM", *near, loc=(-250, 500))
    band = None
    for at, half in ((0.055, 0.007), (0.085, 0.0025)):
        b = m.math("LESS_THAN", m.math("ABSOLUTE", m.math("SUBTRACT", edge, at, loc=(-150, 500)), loc=(-100, 500)), half, loc=(-50, 500))
        band = b if band is None else m.math("MAXIMUM", band, b, loc=(0, 500))
    nz = m.node("ShaderNodeTexNoise", (-500, 300))
    nz.inputs["Scale"].default_value = 2.2
    nz.inputs["Detail"].default_value = 6
    m.link(m.uv, nz.inputs["Vector"])
    worn = m.math("MULTIPLY_ADD", nz.outputs[0], 0.35, loc=(0, 380))
    m.nt.nodes[-1].inputs[2].default_value = 0.82
    col = m.mix(srgb(base), srgb(line), m.math("MULTIPLY", band, 0.8, loc=(60, 500)), loc=(100, 400))
    col = m.mix(col, m.math("MULTIPLY", grain, worn, loc=(80, 300)), 1.0, blend="MULTIPLY", loc=(250, 300))
    m.set(color=col, rough=0.95, sheen=0.35)
    m.normal_map(tex("curly_teddy_natural", "nor"), vec, 1.4 * depth)
    return m


def build_materials():
    W = {}
    W["paint"] = painted("paint", "#ece8e0", 0.82)
    W["ceiling"] = painted("ceiling", "#f7f4ef", 0.92, nstr=0.05)
    W["skirt"] = plain("skirt", "#c9c7c2", 0.3, bevel=0.003)
    W["floor"] = tiles("floor", 4.0, 2.0, "#dddad5", "#c6c1b8", 0.06, jitter=0.03, gap=0.004, noise=0.02, vein=0.08)
    W["antiSkid"] = tiles("antiSkid", 1.0, 1.0, "#c9c2b6", "#a8a196", 0.55, jitter=0.05, gap=0.012, noise=0.15)
    W["walnut"] = textured("walnut", "walnut_veneer", 2.5, rough_mul=0.5, rough_add=0.18, nstr=0.35, bevel=0.004, sat=0.9, value=0.56)
    W["walnutDark"] = textured("walnutDark", "walnut_veneer", 2.5, rough_mul=0.5, rough_add=0.2, nstr=0.35, bevel=0.004, sat=0.75, value=0.33)
    W["fluted"] = fluted("fluted", None)
    W["oak"] = textured("oak", "white_oak_veneer", 3.0, rough_mul=0.6, rough_add=0.15, nstr=0.3, bevel=0.004)
    W["cane"] = weave("cane", "#cfae78")
    W["linen"] = fabric("linen", "#dfd5c3")
    ls = fabric("linenShade", "#f1e6d2", bevel=0.0, sheen=0.2)
    ls.set(emit=srgb("#ffcf8a"), emit_k=1.2, sss=0.0)
    W["linenShade"] = ls
    cur = fabric("curtain", "#e6dfd1", bevel=0.0, nstr=0.5)
    cur.see_through_shadows(0.55)
    W["curtain"] = cur
    W["blind"] = fabric("blind", "#aaa79f", bevel=0.0)
    W["bedding"] = fabric("bedding", "#f2eee6", ph="waffle_pique_cotton", tile=0.8, nstr=0.6, bevel=0.04)
    W["upholstery"] = fabric("upholstery", "#d8c8ac", ph="wool_boucle", tile=0.9, bevel=0.05)
    for k, c in (("olive", "#6c7142"), ("indigo", "#2e3c5f"), ("sage", "#98a689"), ("mustard", "#c49231"), ("rust", "#a24f2c"), ("blue", "#3c5888"), ("cushionWhite", "#f1ede5"), ("towel", "#efe9dd")):
        W[k] = fabric(k, c, ph="waffle_pique_cotton" if k == "towel" else "rough_linen", tile=0.9, bevel=0.05)
    # A block-printed quilt: indigo and cream patches.
    pq = M("patchwork")
    ch = pq.node("ShaderNodeTexChecker", (-500, 100))
    ch.inputs["Scale"].default_value = 5.0
    ch.inputs["Color1"].default_value = srgb("#4a5677")
    ch.inputs["Color2"].default_value = srgb("#e6ddcb")
    pq.link(pq.scaled_uv(1.0), ch.inputs["Vector"])
    pq.set(color=ch.outputs["Color"], rough=0.9, sheen=0.4)
    pq.normal_map(tex("waffle_pique_cotton", "nor"), pq.scaled_uv(0.8), 0.6)
    W["patchwork"] = pq
    W["jute"] = textured("jute", "hessian_230", 0.8, rough_mul=0.0, rough_add=1.0, nstr=1.2)
    sr = fluted("sageRib", srgb("#93a385"), pitch=0.09)
    W["sageRib"] = sr
    W["brass"] = plain("brass", "#c39a58", 0.28, 1.0, bevel=0.002)
    W["blackMetal"] = plain("blackMetal", "#1d1d1d", 0.4, 0.6, bevel=0.002)
    W["aluminium"] = plain("aluminium", "#b9bbbd", 0.3, 1.0, bevel=0.002)
    W["steel"] = plain("steel", "#c8cbce", 0.22, 1.0, bevel=0.002)
    W["steelDark"] = plain("steelDark", "#8c9094", 0.3, 1.0, bevel=0.002)
    W["glass"] = glass("glass")
    W["frosted"] = glass("frosted", rough=0.35, shadow=0.7)
    W["smokedGlass"] = glass("smokedGlass", tint="#6b5a4a", rough=0.04, shadow=0.6)
    W["mirror"] = plain("mirror", "#eef1f2", 0.0, 1.0)
    W["stoneWhite"] = tiles("stoneWhite", 8.0, 8.0, "#f0ede7", "#f0ede7", 0.25, gap=0.0, vein=0.05)
    W["quartz"] = tiles("quartz", 8.0, 8.0, "#e7ddcb", "#e7ddcb", 0.2, gap=0.0, vein=0.06, noise=0.01)
    W["zelligeGreen"] = tiles("zelligeGreen", 0.33, 0.33, "#4f7a5b", "#d9d4c8", 0.08, jitter=0.18, gap=0.025, noise=0.35)
    W["zelligeWhite"] = tiles("zelligeWhite", 0.33, 0.33, "#f3efe6", "#d9d4c8", 0.08, jitter=0.06, gap=0.025, noise=0.35)
    W["stoneBeige"] = tiles("stoneBeige", 2.0, 4.0, "#ddd4c4", "#c9bda8", 0.24, jitter=0.03, gap=0.006, vein=0.035)
    # Toilet walls: large beige tiles with a band of darker mosaic 3.5–4.5 ft up.
    bt = tiles("bandTile", 2.0, 1.0, "#e6dfd2", "#cfc6b6", 0.25, jitter=0.03, gap=0.006)
    W["bandTile"] = bt
    W["screen"] = plain("screen", "#0b0c0e", 0.08, 0.3)
    W["blackGlass"] = plain("blackGlass", "#111214", 0.08, 0.3)
    W["whiteAppliance"] = plain("whiteAppliance", "#f2f2f0", 0.35, bevel=0.004)
    W["ceramic"] = plain("ceramic", "#fbfbf9", 0.06, bevel=0.006)
    W["cabinetWhite"] = plain("cabinetWhite", "#ddd3c2", 0.45, bevel=0.003)
    for k, c in (("leaf", "#3b6631"), ("leafLight", "#5a873a")):
        lm = plain(k, c, 0.55, sss=0.0)
        lm.set(trans=0.0)
        W[k] = lm
    W["stem"] = plain("stem", "#5a6e3a", 0.8)
    tc = M("terracotta")
    nz = tc.node("ShaderNodeTexNoise", (-500, 0))
    nz.inputs["Scale"].default_value = 8
    tc.link(tc.uv, nz.inputs["Vector"])
    tc.set(color=tc.mix(srgb("#b2633e"), srgb("#9a5233"), nz.outputs[0], loc=(0, 100)), rough=0.85)
    tc.bump(nz.outputs[0], 0.15, 0.003)
    W["terracotta"] = tc
    W["potWhite"] = plain("potWhite", "#ebe6dd", 0.6)
    W["soil"] = plain("soil", "#3a2c22", 1.0)
    # Book spines: muted colours, a strip each.
    bk = M("books")
    br = bk.node("ShaderNodeTexBrick", (-500, 0))
    br.inputs["Brick Width"].default_value = 0.12
    br.inputs["Row Height"].default_value = 3.0
    br.inputs["Mortar Size"].default_value = 0.004
    br.inputs["Color1"].default_value = srgb("#8a6f55")
    br.inputs["Color2"].default_value = srgb("#3f4f5e")
    br.inputs["Mortar"].default_value = srgb("#e8e0d0")
    bk.link(bk.uv, br.inputs["Vector"])
    bk.set(color=br.outputs["Color"], rough=0.7)
    W["books"] = bk
    cv = textured("carved", "walnut_veneer", 2.0, tint=srgb("#7a5538"), rough_mul=0.6, rough_add=0.2, nstr=0.3)
    vo = cv.node("ShaderNodeTexVoronoi", (-500, -700))
    vo.feature = "DISTANCE_TO_EDGE"
    vo.inputs["Scale"].default_value = 6.0
    cv.link(cv.uv, vo.inputs["Vector"])
    cv.bump(cv.math("LESS_THAN", vo.outputs[0], 0.06, loc=(-300, -700)), 0.8, 0.006)
    W["carved"] = cv
    W["photo"] = plain("photo", "#8f8a80", 0.35)
    W["cork"] = textured("cork", "hessian_230", 0.5, tint=srgb("#a8845a"), rough_mul=0.0, rough_add=0.95, nstr=0.5)
    W["paper"] = plain("paper", "#f6f3ec", 0.9)
    W["marigold"] = plain("marigold", "#ec8a16", 0.7)
    W["globe"] = plain("globe", "#3f6d98", 0.45)
    # The same cloths for shapes that are properly rounded already (dress.py).
    for k, c, ph, tile in (
        ("linen", "#dfd5c3", "rough_linen", 1.0),
        ("bedding", "#f1eee8", "cotton_jersey", 1.0),
        ("cushionWhite", "#f3f0ea", "cotton_jersey", 1.0),
        ("upholstery", "#cfc1a9", "wool_boucle", 0.9),
        ("olive", "#6b7053", "rough_linen", 0.9),
        ("indigo", "#34425f", "rough_linen", 0.9),
        ("sage", "#9aa68c", "rough_linen", 0.9),
        ("mustard", "#b98e3f", "velour_velvet", 1.2),
        ("rust", "#8f4e36", "velour_velvet", 1.2),
        ("blue", "#4a6288", "rough_linen", 0.9),
    ):
        W["soft:" + k] = fabric("soft:" + k, c, ph=ph, tile=tile, nstr=0.7, bevel=0.0, sheen=0.25)
    W["rugCream"] = rug("rugCream", "#d6cab4", "#a48d6a", 0.55)
    W["rugVintage"] = rug("rugVintage", "#8a6656", "#cdbb9f", 0.75)
    W["rugNavy"] = rug("rugNavy", "#3a4560", "#c9bfa9", 0.75)
    W["spotRing"] = plain("spotRing", "#f4f2ee", 0.4)
    W["cove"] = glow("cove", "#ffe3bd", float(opts.get("cove", 38)))
    W["matte"] = plain("matte", "#f6f3ec", 0.9)
    for k, path in dress.pictures().items():
        a = M("art:" + k)
        a.set(color=a.image(path, a.uv), rough=0.55)
        a.normal_map(tex("rough_linen", "nor"), a.scaled_uv(0.12), 0.25)
        W["art:" + k] = a
    W["lamp"] = glow("lamp", "#fff0d6", 18.0)
    W["bulb"] = glow("bulb", "#ffd59a", 14.0)
    W["flame"] = glow("flame", "#ffb347", 8.0)
    W["led"] = glow("led", "#ffd9a6", 6.0)
    W["display"] = glow("display", "#6fd6b0", 1.5)
    W = {k: v.finish() if isinstance(v, M) else v for k, v in W.items()}
    finish.surfaces(W)
    return W


MATS = build_materials()

# ---------------------------------------------------------------- the home

col_home = bpy.data.collections.new("home")
scene.collection.children.link(col_home)

# One object per part and material, so soft things can be rounded on their own.
dresser = dress.Dresser(data, col_home, lambda k: MATS[k], lambda *a, **k: place_model(*a, **k), lambda *a: lamp(*a))
by_tag = {}
for p in dresser.filter(data["parts"]):
    by_tag.setdefault(f"{p['tag']}|{p['mat']}", []).append(p)

# Cushions, mattresses, quilts and upholstery: real rounded edges, not just shading.
SOFT = {"bedding", "upholstery", "patchwork", "towel", "cushionWhite", "olive", "indigo", "sage", "mustard", "rust", "blue"}
objects = {}
emit_points = {"lamp": [], "bulb": [], "flame": []}
for key, parts in by_tag.items():
    tag = key.split("|")[0]
    verts, faces, uvs, mats, mat_index = [], [], [], [], []
    for p in parts:
        if p["mat"] not in MATS:
            continue
        if p["mat"] not in mats:
            mats.append(p["mat"])
        mi = mats.index(p["mat"])
        base = len(verts)
        v = p["v"]
        pts = [(v[k], v[k + 1], v[k + 2]) for k in range(0, len(v), 3)]
        verts.extend(pts)
        f = p["f"]
        for k in range(0, len(f), 3):
            faces.append((base + f[k], base + f[k + 1], base + f[k + 2]))
            mat_index.append(mi)
            uvs.extend([(p["uv"][2 * f[k + j]], p["uv"][2 * f[k + j] + 1]) for j in range(3)])
        if p["mat"] in emit_points:
            emit_points[p["mat"]].append((tag, pts))
    if not faces:
        continue
    me = bpy.data.meshes.new(key)
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new(name="UV")
    uvl.data.foreach_set("uv", [c for uv in uvs for c in uv])
    for m in mats:
        me.materials.append(MATS[m])
    me.polygons.foreach_set("material_index", mat_index)
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.validate()
    ob = bpy.data.objects.new(key, me)
    col_home.objects.link(ob)
    objects[key] = ob
    if mats[0] in SOFT:
        import bmesh

        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
        bm.to_mesh(me)
        bm.free()
        bv = ob.modifiers.new("soft", "BEVEL")
        bv.width = 0.035
        bv.segments = 4
        bv.limit_method = "ANGLE"
        bv.use_clamp_overlap = True
        bv.harden_normals = True


def clusters(points, eps=0.12):
    """Centres of the separate little pieces (light discs, bulbs) in a cloud of vertices."""
    out = []
    for x, y, z in points:
        for c in out:
            if abs(c[0] / c[3] - x) < eps and abs(c[1] / c[3] - y) < eps and abs(c[2] / c[3] - z) < eps:
                c[0] += x
                c[1] += y
                c[2] += z
                c[3] += 1
                break
        else:
            out.append([x, y, z, 1])
    return [Vector((c[0] / c[3], c[1] / c[3], c[2] / c[3])) for c in out]


def light(kind, name, at, power, color, size=0.05, rot=None, spot=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = power
    ld.color = color[:3]
    if kind in ("POINT", "SPOT"):
        ld.shadow_soft_size = size
    if kind == "AREA":
        ld.shape = "DISK"
        ld.size = size
    if spot:
        ld.spot_size = spot
        ld.spot_blend = 0.9
    ob = bpy.data.objects.new(name, ld)
    ob.location = at
    if rot:
        ob.rotation_euler = rot
    col_home.objects.link(ob)
    return ob


warm = srgb("#ffead2")
DOWN = float(opts.get("down", 6.5))


def lamp(kind, name, at, power):
    """A downlight's beam (dress.py puts them in the false ceilings)."""
    light(kind, name, at, power or DOWN, warm, size=0.035, spot=math.radians(105))


# Recessed downlights: a soft spot under every light disc in the ceilings.
for tag, pts in emit_points["lamp"]:
    if not tag.startswith("shell:"):
        continue
    for k, c in enumerate(clusters(pts, 0.25)):
        light("SPOT", f"down_{tag}_{k}", c - Vector((0, 0, 0.03)), DOWN * 1.3, warm, size=0.05, spot=math.radians(120))
# Pendants, lamps and lanterns: a small warm light in each bulb.
for kind, power in (("bulb", 9.0), ("flame", 3.0)):
    for tag, pts in emit_points[kind]:
        for k, c in enumerate(clusters(pts, 0.1)):
            light("POINT", f"{kind}_{tag}_{k}", c, power, srgb("#ffc98a"), size=0.03)

# ---------------------------------------------------------------- plants from Poly Haven


models = {}


CLOTH = ["#2f3d4f", "#8f4e36", "#d9cdb8", "#5f6b4a", "#b98d4e", "#e9e2d5", "#3a3a3c", "#7d8f86", "#a8644a", "#c7b299", "#4a5a6b", "#6b4a3a"]


def bind_books(books):
    """
    Plain cloth bindings with a thin gilt line round them, in the home's own colours, instead of
    the set's printed covers: homes 01 and 03 are mirror images, and lettering would read backwards.
    """
    n = 96
    bound = {}
    for m in {slot.material for o in books for slot in o.material_slots if slot.material}:
        for node in m.node_tree.nodes:
            if node.type != "TEX_IMAGE" or not node.image or "_cover" not in node.image.name:
                continue
            key = node.image.name
            if key not in bound:
                im = bpy.data.images.new(f"cloth {key}", n, n)
                px = np.ones((n, n, 4), dtype=np.float32)
                at = sum(ord(c) * (i + 3) for i, c in enumerate(key))
                h = CLOTH[at % len(CLOTH)]
                px[..., :3] = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
                for y in (0.1, 0.9):
                    px[int(y * n) : int(y * n) + 2, :, :3] = (0.72, 0.55, 0.3)
                im.pixels.foreach_set(px.reshape(-1))
                im.pack()
                bound[key] = im
            node.image = bound[key]


def append_model(name, group=None):
    """A model's meshes, read in once and copied (sharing their geometry) after that."""
    folder = {"books": "decorative_book_set_01"}.get(name, name)
    if folder not in models:
        path = os.path.join(PH, "models", folder, f"{folder}.blend")
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = [n for n in src.objects]
        models[folder] = [o for o in dst.objects if o is not None and o.type == "MESH"]
        if name == "books":
            bind_books(models[folder])
    return [o.copy() for o in models[folder]]


def place_model(name, centre, height=None, z=0.0, turn=0.0, scale=1.0, pick=0, hang=None):
    if name == "books":
        return place_books(centre, z, turn, pick)
    if name == "shelf_books":
        return shelf_books(*centre, pick)
    obs = append_model(name)
    if not obs:
        return
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in obs:
        o.parent = None
        base = Matrix.LocRotScale(o.location, o.rotation_euler, o.scale)
        for c in o.bound_box:
            w = base @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    # Poly Haven models are true to size; only shrink one that would not fit its spot.
    s = scale if height is None else min(1.0, height / max(hi.z - lo.z, 1e-3))
    if hang is not None:
        z = hang - (hi.z - lo.z) * s
    root = bpy.data.objects.new(f"{name}_root", None)
    col_home.objects.link(root)
    for o in obs:
        col_home.objects.link(o)
        o.parent = root
        o.location -= Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    root.scale = (s, s, s)
    root.location = (centre[0], centre[1], z)
    root.rotation_euler = (0, 0, turn)


def shelf_books(a, b, z, height, out, pick):
    """A row of real books standing between a and b, their spines facing `out`."""
    every = append_model("books")
    small = [o for o in every if o.name.startswith("book_")]
    L = math.dist(a, b)
    u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    s, k, used = 0.0, 0, []
    while True:
        o = small[(pick * 5 + k * 3) % len(small)]
        k += 1
        if o in used:
            break
        xs, ys, zs = zip(*o.bound_box)
        thick, fit = max(xs) - min(xs), min(1.0, height / (max(zs) - min(zs)))
        if s + thick > L:
            break
        used.append(o)
        col_home.objects.link(o)
        o.parent = None
        # The spines of the set face -y.
        x, y, w = Vector((*u, 0)), Vector((-out[0], -out[1], 0)), Vector((0, 0, 1))
        if x.cross(y).z < 0:
            x = -x
        m = Matrix(((x[0], y[0], 0, a[0] + u[0] * (s + thick / 2)), (x[1], y[1], 0, a[1] + u[1] * (s + thick / 2)), (0, 0, 1, z), (0, 0, 0, 1)))
        o.matrix_world = m @ Matrix.Scale(fit, 4) @ Matrix.Translation((-(max(xs) + min(xs)) / 2, -(max(ys) + min(ys)) / 2, -min(zs)))
        s += thick * 1.03
    for o in every:
        if o not in used:
            bpy.data.objects.remove(o)


def place_books(centre, z, turn, pick):
    """Two or three real books lying in a stack, the biggest at the bottom."""
    every = append_model("books")
    big = [o for o in every if o.name.startswith("catalogue_hardcover")]
    small = [o for o in every if o.name.startswith("book_")]
    first = (pick * 7) % len(small)
    stack = [big[pick % len(big)], small[first], small[(first + 5) % len(small)]][: 3 if pick % 2 else 2]
    for k, o in enumerate(stack):
        xs, ys, zs = zip(*o.bound_box)
        thick, deep, tall = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
        col_home.objects.link(o)
        o.parent = None
        # Lay it down (its spine was upright), centre it, then turn it a little from the last.
        lay = Matrix.Rotation(math.radians(90), 4, "Y") @ Matrix.Translation((-(max(xs) + min(xs)) / 2, -(max(ys) + min(ys)) / 2, -(max(zs) + min(zs)) / 2))
        at = Matrix.Translation((centre[0], centre[1], z + thick / 2)) @ Matrix.Rotation(turn + (0, 0.22, -0.16)[k], 4, "Z")
        o.matrix_world = at @ lay
        z += thick + 0.0005
    for o in every:
        if o not in stack:
            bpy.data.objects.remove(o)


def reach_of(name):
    """A sample of a model's points about its foot (as place_model stands it), its outermost ones among them."""
    pts = []
    for o in append_model(name):
        v = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", v)
        m = np.array(Matrix.LocRotScale(o.location, o.rotation_euler, o.scale))
        pts.append(v.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        bpy.data.objects.remove(o)
    p = np.concatenate(pts)
    lo, hi = p.min(axis=0), p.max(axis=0)
    p -= np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    a = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    far = np.unique((p[:, :2] @ np.stack([np.cos(a), np.sin(a)])).argmax(axis=0))
    some = np.random.default_rng(1).choice(len(p), min(len(p), 1500), replace=False)
    return p[np.concatenate([far, some])]


# How high the pieces a plant may stand beside reach; anything not listed is about table height.
FULL = {"wardrobe", "crockery", "tallCabinet", "fridge", "appliance", "shelf", "mirrorTall", "mirrorArch", "mirrorOval"}
ABOVE = {"rug", "art", "ac", "pendant", "lantern", "mirror", "photos", "sconce", "uppers", "purifier"}


def stand(name, it, turn):
    """
    Where a plant goes: as near its place on the plan as it can with its pot and leaves clear of
    the walls, the furniture, the curtains and the doorways, turned whichever way fits best.
    """
    room = it["room"]
    if not room:
        return it["centre"], turn
    pts = reach_of(name)
    walls = [(np.array(p), np.array(q)) for p, q in dress.edges(room["outline"])]
    solid = []
    for o in data["items"]:
        if o is it or o["room"] is not room or o["kind"] in ABOVE or o["kind"] in PLANTS:
            continue
        (cx, cy), (w, d) = o["centre"], o["size"]
        solid.append((cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, 9.0 if o["kind"] in FULL else 0.9))
    for o in data["openings"]:
        a, b = np.array(o["a"]), np.array(o["b"])
        if o["kind"] == "open" or not any(dress.seg_dist(a, p, q) < 0.06 and dress.seg_dist(b, p, q) < 0.06 for p, q in walls):
            continue
        u = (b - a) / np.linalg.norm(b - a)
        if o["kind"] in ("window", "slider"):
            if room["style"] not in ("living", "master", "dining"):
                continue
            parts = [(a - u * 0.18, a + u * 0.25), (b - u * 0.25, b + u * 0.18)]
            deep = 0.21
        else:
            parts, deep = [(a, b)], 0.3
        for p, q in parts:
            lo, hi = np.minimum(p, q), np.maximum(p, q)
            flat = np.array([abs(u[1]), abs(u[0])]) * deep
            solid.append((*sorted((lo[0] - flat[0], hi[0] + flat[0])), *sorted((lo[1] - flat[1], hi[1] + flat[1])), 9.0))
    best = None
    steps = np.arange(-0.5, 0.501, 0.05)
    for k in range(12):
        t = turn + k * math.pi / 6
        c, s = math.cos(t), math.sin(t)
        x0, y0, z = pts[:, 0] * c - pts[:, 1] * s, pts[:, 0] * s + pts[:, 1] * c, pts[:, 2]
        for dx in steps:
            for dy in steps:
                far = math.hypot(dx, dy)
                if far > 0.5 or (best and far >= best[0]):
                    continue
                x, y = x0 + it["centre"][0] + dx, y0 + it["centre"][1] + dy
                odd = np.zeros(len(x), bool)
                near = np.full(len(x), 9.0)
                for (x1, y1), (x2, y2) in walls:
                    if y1 != y2:
                        odd ^= ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
                    e = np.array([x2 - x1, y2 - y1])
                    g = np.clip(((x - x1) * e[0] + (y - y1) * e[1]) / (e @ e), 0, 1)
                    near = np.minimum(near, np.hypot(x - x1 - g * e[0], y - y1 - g * e[1]))
                cost = far + 40 * np.mean(~odd | (near < 0.03))
                for a0, a1, b0, b1, top in solid:
                    if best and cost >= best[0]:
                        break
                    cost += 6 * np.mean((x > a0) & (x < a1) & (y > b0) & (y < b1) & (z < top))
                if best is None or cost < best[0]:
                    best = (cost, (it["centre"][0] + dx, it["centre"][1] + dy), t, far)
    print(f"{it['kind']} {it['i']} in {room['name']}: moved {best[3]:.2f} m, left over {best[0] - best[3]:.3f}", flush=True)
    return best[1], best[2]


# A 1.35 m leafy plant in a terracotta pot, a 0.84 m one, and a small succulent.
PLANTS = {"plantTall": "potted_plant_01", "plant": "potted_plant_02", "planter": "potted_plant_02"}
for it in data["items"]:
    model = PLANTS.get(it["kind"])
    if not model:
        continue
    for key in [t for t in objects if t.startswith(f"item:{it['i']}:")]:
        bpy.data.objects.remove(objects.pop(key))
    spot, turn = stand(model, it, (it["i"] * 1.7) % 6.28)
    place_model(model, spot, None, it["z"], turn=turn)

dresser.furnish()
finish.fruit()

# ---------------------------------------------------------------- water, and the light it throws

# A brass urli of floating marigolds, in a corner nobody walks through: (room, where it stands,
# where its ripples come from and fall).
URLI = {
    "3bhk": [("living", (8.81, -2.13), (9.75, -2.2, 0.3), (8.54, -2.1, 1.5)), ("foyer", (10.74, -10.62), (11.5, -10.75, 0.3), (10.37, -10.55, 1.5))],
    "2bhk": [("living", (7.285, -6.98), (8.1, -6.8, 0.3), (7.02, -6.95, 1.5))],
}
RIPPLE = float(opts.get("ripple", 3))
for slug, at, start, wall in URLI.get(TYPE, []):
    ri = next(i for i, r in enumerate(data["rooms"]) if r["slug"] == slug)
    finish.urli(col_home, MATS, at)
    finish.ripples(col_home, f"ripple:{ri}", start, wall, RIPPLE)
# In the showers, off the wet floor onto the tiles behind.
BACK = {"top": (0, 1), "bottom": (0, -1), "left": (-1, 0), "right": (1, 0)}
for it in data["items"]:
    if it["kind"] == "shower" and it["room"]:
        n, half = BACK[it["back"]], min(it["size"]) / 2
        x, y = it["centre"]
        finish.ripples(col_home, f"ripple:{data['rooms'].index(it['room'])}", (x - n[0] * half * 0.95, y - n[1] * half * 0.95, 0.08), (x + n[0] * half, y + n[1] * half, 1.35), RIPPLE * 0.7, color="#eef5f4")

# ---------------------------------------------------------------- daylight and render settings

outside.sky_light(scene)
cy = outside.cycles(scene, SAMPLES)
cy.adaptive_threshold = float(opts.get("noise", 0.014))
cy.max_bounces = 8
cy.diffuse_bounces = 4
cy.glossy_bounces = 4
cy.transmission_bounces = 8
cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 6.0
try:
    cy.denoising_prefilter = "ACCURATE"
except Exception:
    pass
cy.caustics_reflective = False
cy.caustics_refractive = False
# What clear glass looks out on is left transparent (the walk-through fills it by floor).
scene.render.film_transparent = True
cy.film_transparent_glass = True
cy.film_transparent_roughness = 0.1
outside.look(scene)
# A photographer's exposure for the room; the views outside keep their own (sky.py).
EXPOSURE = float(opts.get("exposure", 1.75))
scene.view_settings.use_white_balance = True
scene.view_settings.white_balance_temperature = float(opts.get("kelvin", 5600))
scene.view_settings.white_balance_tint = 10
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"

# ---------------------------------------------------------------- the camera

cd = bpy.data.cameras.new("view")
cd.type = "PANO"
cd.panorama_type = "EQUIRECTANGULAR"
cd.clip_start = 0.05
cam = bpy.data.objects.new("view", cd)
scene.collection.objects.link(cam)
scene.camera = cam
finish.lens(cd, float(opts.get("focus", 3.2)), float(opts.get("fstop", 8)))
finish.develop(scene, strength=float(opts.get("bloom", 0.1)))

if opts["save"]:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opts["save"]))

# ---------------------------------------------------------------- the sun through this room's windows


def windows_of(room):
    """The room's windows and balcony doors as (middle, along, out, width), the widest first."""
    out = []
    for o in data["openings"]:
        if o["kind"] not in ("window", "slider"):
            continue
        a, b = o["a"], o["b"]
        if not any(dress.seg_dist(a, p, q) < 0.06 and dress.seg_dist(b, p, q) < 0.06 for p, q in dress.edges(room["outline"])):
            continue
        L = math.dist(a, b)
        u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        n = (-u[1], u[0])
        m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if dress.inside(room["outline"], (m[0] + n[0] * 0.1, m[1] + n[1] * 0.1)):
            n = (-n[0], -n[1])
        out.append((m, u, n, L, o["kind"]))
    return sorted(out, key=lambda w: -w[3])


def reach(room, m, d):
    """How far a line from a window runs across the floor before it meets a wall."""
    t = 0.1
    while t < 12 and dress.inside(room["outline"], (m[0] + d[0] * t, m[1] + d[1] * t)):
        t += 0.05
    return t


SUN = float(opts.get("sun", 6.5))
# Late afternoon: a low, wide sun through haze, warm but well short of orange.
sun = light("SUN", "sun", (0, 0, 20), SUN, srgb(opts.get("suncolor", "#ffe0b8")))
sun.data.angle = math.radians(float(opts.get("sunsize", 2.4)))
portals = []


def daylight(room):
    """
    Turns the sun so it falls into the room through its widest window, slanting across it, and
    marks every window as the way the sky gets in. Rooms with none are lit from the living room.
    """
    for o in portals:
        bpy.data.objects.remove(o)
    portals.clear()
    mine = windows_of(room)
    source = room
    if not mine:
        source = next(r for r in data["rooms"] if r["style"] == "living")
    ws = windows_of(source)
    m, u, n, L, kind = ws[0]
    best = None
    for side in (-1, 1):
        a = math.radians(34) * side
        d = (-(n[0] * math.cos(a) - n[1] * math.sin(a)), -(n[0] * math.sin(a) + n[1] * math.cos(a)))
        r = reach(source, m, d)
        if best is None or r > best[0]:
            best = (r, d)
    el = math.radians(19 if kind == "slider" else 24)
    way = Vector((best[1][0] * math.cos(el), best[1][1] * math.cos(el), -math.sin(el)))
    sun.rotation_euler = way.to_track_quat("-Z", "Y").to_euler()
    for m, u, n, L, kind in ws:
        ld = bpy.data.lights.new("portal", "AREA")
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = L, 2.2
        ld.cycles.is_portal = True
        ob = bpy.data.objects.new("portal", ld)
        ob.location = (m[0] + n[0] * 0.12, m[1] + n[1] * 0.12, 1.35)
        ob.rotation_euler = Vector((-n[0], -n[1], 0)).to_track_quat("-Z", "Z").to_euler()
        col_home.objects.link(ob)
        portals.append(ob)


def near(room):
    """The rooms whose lamps can matter to this one: next door, or beyond an open passage."""
    rooms = data["rooms"]
    joined = {}
    for o in data["openings"]:
        if o["kind"] in ("window", "slider", "entry"):
            continue
        both = [i for i, r in enumerate(rooms) if any(dress.seg_dist(o["a"], p, q) < 0.06 and dress.seg_dist(o["b"], p, q) < 0.06 for p, q in dress.edges(r["outline"]))]
        for i in both:
            joined.setdefault(i, []).extend((j, o["kind"]) for j in both if j != i)
    at = rooms.index(room)
    seen = {at}
    for j, _ in joined.get(at, []):
        seen.add(j)
        seen.update(k for k, kind in joined.get(j, []) if kind == "open")
    return seen


# Which room each lamp, light strip and bulb is in.
lamps_in = {}
for ob in col_home.objects:
    n = ob.name
    ri = None
    if n.startswith("cove:"):
        ri = int(n[5:].split("~")[0])
        if ob.type == "MESH" and "~led" not in n and "~on" not in n:
            continue
    elif n.startswith("ripple:"):
        ri = int(n[7:].split(".")[0])
    elif n.startswith("down_shell:"):
        ri = int(n[11:].split("_")[0])
    elif n.startswith(("bulb_item:", "flame_item:")):
        it = data["items"][int(n.split(":")[1])]
        ri = data["rooms"].index(it["room"]) if it["room"] else None
    if ri is not None:
        lamps_in.setdefault(ri, []).append(ob)


def rendered(path, w, h):
    """A finished render of this size is already there (a PNG's size is in its header)."""
    try:
        with open(path, "rb") as f:
            head = f.read(24)
    except OSError:
        return False
    return head[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", head[16:24]) == (w, h)


outdir = opts.get("out") or os.path.join(CACHE, "out", TYPE)
os.makedirs(outdir, exist_ok=True)


def shoot(path, lon, lat, ppd, samples):
    """One equirectangular render from the camera as it stands; skipped with --keep if done."""
    cd.longitude_min, cd.longitude_max = -lon / 2, lon / 2
    cd.latitude_min, cd.latitude_max = -lat, lat
    scene.render.resolution_x = int(round(math.degrees(lon) * ppd))
    scene.render.resolution_y = int(round(math.degrees(2 * lat) * ppd))
    scene.render.resolution_percentage = 100
    if opts.get("crop"):
        # A test piece: x0,x1,y0,y1 as fractions from the top left.
        x0, x1, y0, y1 = map(float, opts["crop"].split(","))
        r = scene.render
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0, x1, 1 - y1, 1 - y0
    scene.render.filepath = path
    cy.samples = samples
    if KEEP and rendered(path, scene.render.resolution_x, scene.render.resolution_y):
        print(f"keeping {os.path.basename(path)}", flush=True)
        return
    print(f"rendering {os.path.basename(path)} {scene.render.resolution_x}x{scene.render.resolution_y}", flush=True)
    bpy.ops.render.render(write_still=True)


for room in data["rooms"]:
    if ONLY and room["slug"] not in ONLY:
        continue
    v = room["view"]
    # Doors standing open in this room (and the one you came in by) are swung right back:
    # leave their leaves out of the shot.
    leaves = {f"opening:{o}:leaf" for o in room.get("leaves", [v.get("via", -1)])}
    hidden = [ob for key, ob in objects.items() if key.split("|")[0] in leaves]
    for ob in hidden:
        ob.hide_render = True
    cam.location = (v["at"][0], v["at"][1], EYE)
    cam.rotation_euler = (math.radians(90), 0, v["turn"])
    daylight(room)
    close = near(room)
    for ri, obs in lamps_in.items():
        for ob in obs:
            ob.hide_render = ri not in close
    # A room with no window of its own is lit by its lamps: turned up, and exposed for them.
    dim = not windows_of(room)
    for ob in lamps_in.get(data["rooms"].index(room), []):
        if ob.type == "LIGHT" and "ripple" not in ob.name:
            ob.data.energy *= 1.4 if dim else 1.0
    scene.view_settings.exposure = EXPOSURE + (0.25 if dim else 0.0)
    shoot(os.path.join(outdir, f"{room['slug']}.png"), v["span"], v["lat"], PPD, SAMPLES)
    if FILL:
        shoot(os.path.join(outdir, f"{room['slug']}.all.png"), 2 * math.pi, math.pi / 2, float(opts["fillppd"]), int(opts["fillsamples"]))
    for ob in lamps_in.get(data["rooms"].index(room), []):
        if ob.type == "LIGHT" and "ripple" not in ob.name:
            ob.data.energy /= 1.4 if dim else 1.0
    for ob in hidden:
        ob.hide_render = False
print("done", flush=True)
