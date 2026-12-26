"""
The photographic finish on the rooms (scene.py): what makes a clean model look photographed.

    procedural noise         drift, marble: no surface is one flat colour
    normal mapping           grain: roller marks in paint, on top of the scanned normal maps
    roughness mapping        smudge: polish, wear and handling, uneven across every surface
    ambient occlusion        occlude: a little darker where surfaces meet
    soft directional shadow  the low sun is wide and hazy (scene.py: daylight)
    subsurface scattering    skin, through: china, stone, petals; curtains, shades and leaves
    planar reflection        polish: a clear coat over the marble floor
    water caustics           ripples: light thrown off the water in the urli and the showers
    fresnel rim light        polish, velvet: coats and cloth brighten towards their edges
    depth of field           lens: focused on the room, things at your elbow a little soft
    bloom and colour grade   develop (bloom), and publish.py: grade
"""
import math

import bpy
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- node helpers


def bsdf_of(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def source(nt, sock):
    """What feeds an input: its link, or a node holding its value."""
    if sock.is_linked:
        return sock.links[0].from_socket
    if sock.type == "RGBA":
        n = nt.nodes.new("ShaderNodeRGB")
        n.outputs[0].default_value = sock.default_value
    else:
        n = nt.nodes.new("ShaderNodeValue")
        n.outputs[0].default_value = sock.default_value
    return n.outputs[0]


def calc(nt, op, a, b=0.0, c=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for k, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[k].default_value = v
        else:
            nt.links.new(v, n.inputs[k])
    return n.outputs[0]


def noise(nt, scale, detail=5.0, rough=0.5, twist=0.0, stretch=None):
    """Noise through the room itself (metres), so it never repeats and never follows the seams."""
    p = nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"]
    if stretch:
        m = nt.nodes.new("ShaderNodeMapping")
        m.inputs["Scale"].default_value = stretch
        nt.links.new(p, m.inputs["Vector"])
        p = m.outputs[0]
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = rough
    n.inputs["Distortion"].default_value = twist
    nt.links.new(p, n.inputs["Vector"])
    return n.outputs[0]


def ranged(nt, v, a, b, lo, hi, smooth=True):
    n = nt.nodes.new("ShaderNodeMapRange")
    if smooth:
        n.interpolation_type = "SMOOTHSTEP"
    for name, x in (("From Min", a), ("From Max", b), ("To Min", lo), ("To Max", hi)):
        n.inputs[name].default_value = x
    nt.links.new(v, n.inputs["Value"])
    return n.outputs[0]


def times(nt, col, by):
    """A colour multiplied by a value or a colour."""
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = "MULTIPLY"
    n.inputs[0].default_value = 1.0
    nt.links.new(col, n.inputs[6])
    nt.links.new(by, n.inputs[7])
    return n.outputs[2]


def blend(nt, a, b, k):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    nt.links.new(k, n.inputs[0])
    nt.links.new(a, n.inputs[6])
    if isinstance(b, tuple):
        n.inputs[7].default_value = b
    else:
        nt.links.new(b, n.inputs[7])
    return n.outputs[2]


# ---------------------------------------------------------------- surfaces


def drift(mat, amount, scale=0.7, stretch=None):
    """The colour wanders a little across the surface."""
    nt, b = mat.node_tree, bsdf_of(mat)
    s = b.inputs["Base Color"]
    n = noise(nt, scale, 6, 0.55, stretch=stretch)
    nt.links.new(times(nt, source(nt, s), ranged(nt, n, 0.28, 0.72, 1 - amount, 1 + amount * 0.4)), s)


def smudge(mat, amount, scale=3.0):
    """Polish worn unevenly: broad patches with finer handling marks in them."""
    nt, b = mat.node_tree, bsdf_of(mat)
    s = b.inputs["Roughness"]
    a = noise(nt, scale, 4, 0.6)
    f = noise(nt, scale * 9, 3, 0.7, twist=0.6)
    v = calc(nt, "ADD", calc(nt, "MULTIPLY", a, 0.65), calc(nt, "MULTIPLY", f, 0.35))
    v = calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", v, 0.5), amount * 4)
    v = calc(nt, "ADD", source(nt, s), v)
    nt.links.new(ranged(nt, v, 0.015, 1.0, 0.015, 1.0, smooth=False), s)


def grain(mat, strength, scale, distance=0.0008, detail=3.0):
    """Fine relief on top of whatever normal map is there."""
    nt, b = mat.node_tree, bsdf_of(mat)
    s = b.inputs["Normal"]
    n = nt.nodes.new("ShaderNodeBump")
    n.inputs["Strength"].default_value = strength
    n.inputs["Distance"].default_value = distance
    nt.links.new(noise(nt, scale, detail, 0.6), n.inputs["Height"])
    if s.is_linked:
        nt.links.new(s.links[0].from_socket, n.inputs["Normal"])
    nt.links.new(n.outputs[0], s)


def occlude(mat, depth=0.35, reach=0.12):
    """Dust and shade gather where surfaces meet."""
    nt, b = mat.node_tree, bsdf_of(mat)
    s = b.inputs["Base Color"]
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 1  # (one ray a sample averages out just as smooth, and is far quicker)
    ao.inputs["Distance"].default_value = reach
    nt.links.new(times(nt, source(nt, s), ranged(nt, ao.outputs["AO"], 0.35, 1.0, 1 - depth, 1.0)), s)


def polish(mat, weight, rough, ior=1.5):
    """A clear coat: reflects more the flatter you look along it."""
    b = bsdf_of(mat)
    b.inputs["Coat Weight"].default_value = weight
    b.inputs["Coat Roughness"].default_value = rough
    b.inputs["Coat IOR"].default_value = ior


def velvet(mat, weight, rough=0.35):
    """Cloth that catches the light along its edges."""
    b = bsdf_of(mat)
    b.inputs["Sheen Weight"].default_value = weight
    b.inputs["Sheen Roughness"].default_value = rough


def skin(mat, weight, scale, radius=(1.0, 0.82, 0.62)):
    """Light goes a little way in (scale, metres) and comes out softened."""
    b = bsdf_of(mat)
    b.inputs["Subsurface Weight"].default_value = weight
    b.inputs["Subsurface Scale"].default_value = scale
    b.inputs["Subsurface Radius"].default_value = radius


def through(mat, amount, tint=(1.0, 0.95, 0.86, 1.0)):
    """Thin things glow with the light behind them: curtains, lampshades, leaves."""
    nt, b = mat.node_tree, bsdf_of(mat)
    if b is None or not b.outputs[0].is_linked:
        return
    outs = [l.to_socket for l in b.outputs[0].links]
    tr = nt.nodes.new("ShaderNodeBsdfTranslucent")
    t = nt.nodes.new("ShaderNodeRGB")
    t.outputs[0].default_value = tint
    nt.links.new(times(nt, source(nt, b.inputs["Base Color"]), t.outputs[0]), tr.inputs["Color"])
    if b.inputs["Normal"].is_linked:
        nt.links.new(b.inputs["Normal"].links[0].from_socket, tr.inputs["Normal"])
    mx = nt.nodes.new("ShaderNodeMixShader")
    mx.inputs[0].default_value = amount
    for s in outs:
        nt.links.new(mx.outputs[0], s)
    nt.links.new(b.outputs[0], mx.inputs[1])
    nt.links.new(tr.outputs[0], mx.inputs[2])


def marble(mat, vein, cloud=0.07, scale=0.55, strength=0.5):
    """Veined stone: soft clouds, long wandering veins, and a net of hairlines between them."""
    nt, b = mat.node_tree, bsdf_of(mat)
    s = b.inputs["Base Color"]
    col = source(nt, s)
    col = times(nt, col, ranged(nt, noise(nt, scale * 1.4, 9, 0.6, 0.8), 0.3, 0.72, 1 - cloud, 1.0))
    mask = ranged(nt, noise(nt, scale * 0.8, 3), 0.42, 0.66, 0.0, 1.0)
    for sc, twist, width, k in ((scale, 2.2, 0.030, strength), (scale * 2.9, 1.6, 0.014, strength * 0.45)):
        n = noise(nt, sc, 8, 0.62, twist)
        ridge = ranged(nt, calc(nt, "ABSOLUTE", calc(nt, "SUBTRACT", n, 0.5)), 0.0, width, 1.0, 0.0)
        col = blend(nt, col, vein, calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", ridge, mask), k))
    nt.links.new(col, s)


def srgb(h):
    c = [int(h[k : k + 2], 16) / 255 for k in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def surfaces(W):
    """The finish on every material scene.py makes."""
    def on(names, *steps):
        for k in names.split():
            for name in (k, "soft:" + k):
                mat = W.get(name)
                if mat is not None and bsdf_of(mat):
                    for f, *a in steps:
                        f(mat, *a)

    marble(W["floor"], srgb("#a89c8b"), cloud=0.06, scale=0.42, strength=0.5)
    on("floor", (smudge, 0.035, 1.6), (polish, 0.7, 0.012, 1.55))
    on("quartz stoneWhite stoneBeige", (smudge, 0.06, 4.0), (skin, 0.08, 0.004), (polish, 0.4, 0.05))
    marble(W["stoneBeige"], srgb("#b39c7c"), cloud=0.05, scale=1.1, strength=0.35)
    on("antiSkid bandTile", (drift, 0.06, 1.1), (smudge, 0.08, 3.0), (grain, 0.12, 160, 0.0008))
    on("zelligeGreen zelligeWhite", (smudge, 0.05, 6.0), (polish, 0.6, 0.03))
    # Emulsion put on with a roller; a shade darker into the corners.
    on("paint", (drift, 0.035, 0.6), (smudge, 0.09, 2.2), (grain, 0.10, 210, 0.0007), (occlude, 0.34, 0.14))
    on("ceiling matte", (drift, 0.025, 0.5), (grain, 0.06, 210, 0.0006), (occlude, 0.28, 0.14))
    on("skirt cabinetWhite whiteAppliance", (smudge, 0.07, 5.0), (occlude, 0.35, 0.05), (polish, 0.25, 0.12))
    # Lacquered veneer: every board its own tone, a thin coat over the grain.
    on("walnut walnutDark fluted oak carved sageRib", (drift, 0.16, 0.9, (1, 1, 0.35)), (smudge, 0.07, 5.0), (occlude, 0.3, 0.05), (polish, 0.22, 0.16))
    on("brass", (smudge, 0.05, 14.0), (drift, 0.03, 9.0))
    # Brushed: a fine grain one way, handled but clean.
    on("steel steelDark aluminium", (smudge, 0.025, 6.0))
    on("screen blackGlass", (smudge, 0.035, 7.0), (polish, 0.5, 0.02))
    on("ceramic potWhite", (skin, 0.14, 0.004), (polish, 0.6, 0.02))
    on("terracotta soil cork jute", (drift, 0.14, 5.0), (grain, 0.25, 90, 0.002))
    on("marigold", (skin, 0.35, 0.006, (1.0, 0.45, 0.12)))
    for k in ("linen", "upholstery", "bedding", "patchwork", "cushionWhite", "towel", "olive", "indigo", "sage", "blue", "blind"):
        on(k, (velvet, 0.5), (drift, 0.05, 2.4))
    on("mustard rust", (velvet, 0.95, 0.28), (drift, 0.07, 3.0))
    for k, a in (("curtain", 0.42), ("linenShade", 0.45), ("leaf", 0.35), ("leafLight", 0.4)):
        through(W[k], a, (1.0, 1.0, 0.7, 1.0) if k.startswith("leaf") else (1.0, 0.93, 0.82, 1.0))


def fruit():
    """Apples and limes are a little waxy. (The potted plants' leaves already let light through.)"""
    for mat in bpy.data.materials:
        if mat.use_nodes and bsdf_of(mat) and mat.name.startswith(("food_apple", "food_lime")):
            skin(mat, 0.2, 0.006, (1.0, 0.5, 0.25))


# ---------------------------------------------------------------- water


def water():
    mat = bpy.data.materials.new("water")
    mat.use_nodes = True
    nt = mat.node_tree
    b = bsdf_of(mat)
    b.inputs["Base Color"].default_value = (0.93, 0.98, 0.98, 1)
    b.inputs["Roughness"].default_value = 0.0
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["IOR"].default_value = 1.33
    grain(mat, 0.35, 16.0, 0.012, 1.0)
    # Light reaches the bowl under it.
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    lp = nt.nodes.new("ShaderNodeLightPath")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mx = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Shadow Ray"], mx.inputs[0])
    nt.links.new(b.outputs[0], mx.inputs[1])
    nt.links.new(tr.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    return mat


def lathe(profile, seg=72):
    """A shape turned from (radius, height) points."""
    verts = [(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z) for r, z in profile for i in range(seg)]
    faces = [(k * seg + i, k * seg + (i + 1) % seg, (k + 1) * seg + (i + 1) % seg, (k + 1) * seg + i) for k in range(len(profile) - 1) for i in range(seg)]
    return verts, faces


def blossom(radius, petals=70, seed=0):
    """A marigold head: short petals in a spiral, curling up towards the middle."""
    verts, faces = [], []
    for i in range(petals):
        t = (i + 0.5) / petals
        a = i * 2.39996 + seed
        r = radius * math.sqrt(t) * 0.86
        z = radius * 0.62 * (1 - t) ** 0.8
        lean = 0.35 + 0.95 * t
        w = radius * 0.2
        ln = radius * 0.34
        ca, sa = math.cos(a), math.sin(a)
        base = (r * ca, r * sa, z)
        tip = (base[0] + ca * ln * math.sin(lean), base[1] + sa * ln * math.sin(lean), z + ln * math.cos(lean))
        mid = tuple((p + q) / 2 for p, q in zip(base, tip))
        k = len(verts)
        verts += [base, (mid[0] - sa * w, mid[1] + ca * w, mid[2] + 0.1 * w), tip, (mid[0] + sa * w, mid[1] - ca * w, mid[2] + 0.1 * w)]
        faces.append((k, k + 1, k + 2, k + 3))
    return verts, faces


def solid(col, name, verts, faces, mat, matrix):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.matrix_world = matrix
    col.objects.link(ob)
    return ob


def ripples(col, name, at, towards, power, spread=74.0, scale=9.5, color="#ffe9c9"):
    """
    The net of light that water throws on the wall beside it: a low spot shining up at it, its
    beam broken up by two layers of wandering cells, bright along their edges.
    """
    ld = bpy.data.lights.new(name, "SPOT")
    ld.energy = power
    ld.color = srgb(color)[:3]
    ld.spot_size = math.radians(spread)
    ld.spot_blend = 1.0
    ld.shadow_soft_size = 0.004
    ld.use_nodes = True
    nt = ld.node_tree
    em = next(n for n in nt.nodes if n.type == "EMISSION")
    d = nt.nodes.new("ShaderNodeTexCoord").outputs["Normal"]
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(d, sep.inputs[0])
    xy = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(calc(nt, "DIVIDE", sep.outputs[0], sep.outputs[2]), xy.inputs[0])
    nt.links.new(calc(nt, "DIVIDE", sep.outputs[1], sep.outputs[2]), xy.inputs[1])
    wob = nt.nodes.new("ShaderNodeTexNoise")
    wob.inputs["Scale"].default_value = scale * 0.9
    nt.links.new(xy.outputs[0], wob.inputs["Vector"])
    ad = nt.nodes.new("ShaderNodeVectorMath")
    ad.operation = "MULTIPLY_ADD"
    ad.inputs[1].default_value = (0.07, 0.07, 0)
    nt.links.new(wob.outputs["Color"], ad.inputs[0])
    nt.links.new(xy.outputs[0], ad.inputs[2])
    total = None
    for s, w, k in ((scale, 0.11, 1.0), (scale * 1.7, 0.09, 0.4)):
        vo = nt.nodes.new("ShaderNodeTexVoronoi")
        vo.feature = "DISTANCE_TO_EDGE"
        vo.inputs["Scale"].default_value = s
        nt.links.new(ad.outputs[0], vo.inputs["Vector"])
        line = calc(nt, "POWER", ranged(nt, vo.outputs["Distance"], 0.0, w * 2.2, 1.0, 0.0), 2.0)
        line = calc(nt, "MULTIPLY", line, k)
        total = line if total is None else calc(nt, "ADD", total, line)
    nt.links.new(calc(nt, "MULTIPLY_ADD", total, 2.6, 0.06), em.inputs["Strength"])
    ob = bpy.data.objects.new(name, ld)
    ob.location = at
    ob.rotation_euler = (Vector(towards) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    col.objects.link(ob)
    return ob


def urli(col, mats, at, radius=0.23):
    """A wide brass bowl of water with marigolds floating in it. `at` is on the floor."""
    R, h = radius, radius * 0.42
    outer = [(0.0, 0.012), (R * 0.42, 0.012), (R * 0.46, 0.0), (R * 0.5, 0.0), (R * 0.52, 0.016), (R * 0.78, h * 0.34), (R * 0.95, h * 0.72), (R * 0.985, h * 0.94), (R * 1.07, h), (R * 1.075, h + 0.006)]
    inner = [(R * 1.05, h + 0.008), (R * 0.95, h * 0.95), (R * 0.91, h * 0.72), (R * 0.74, h * 0.4), (R * 0.45, h * 0.2), (0.0, h * 0.17)]
    m = Matrix.Translation((at[0], at[1], at[2] if len(at) > 2 else 0.0))
    solid(col, "urli", *lathe(outer + inner), mats["brass"], m)
    top = h * 0.8
    seg = 72
    r = R * 0.915
    disc = [(0, 0, top)] + [(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), top) for i in range(seg)]
    solid(col, "urli water", disc, [(0, i + 1, (i + 1) % seg + 1) for i in range(seg)], bpy.data.materials.get("water") or water(), m)
    for k, (a, d, s) in enumerate(((0.4, 0.52, 0.036), (1.5, 0.62, 0.03), (2.6, 0.42, 0.038), (3.7, 0.66, 0.031), (4.6, 0.35, 0.034), (5.6, 0.64, 0.035))):
        v, f = blossom(s, seed=k)
        solid(col, f"urli flower {k}", v, f, mats["marigold"], m @ Matrix.Translation((R * d * math.cos(a), R * d * math.sin(a), top - 0.004)))


# ---------------------------------------------------------------- the camera and the darkroom


def lens(cd, focus=3.2, fstop=8.0):
    """Focus on the room; what is within arm's reach goes a little soft."""
    cd.dof.use_dof = fstop > 0
    if fstop > 0:
        cd.dof.focus_distance = focus
        cd.dof.aperture_fstop = fstop
        cd.dof.aperture_blades = 7


def develop(scene, threshold=1.1, strength=0.10, size=0.55):
    """Bloom: the brightest lights spill a little into what is round them, as in a real lens."""
    ng = bpy.data.node_groups.new("develop", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    rl = ng.nodes.new("CompositorNodeRLayers")
    gl = ng.nodes.new("CompositorNodeGlare")
    gl.inputs["Type"].default_value = "Bloom"
    gl.inputs["Quality"].default_value = "High"
    gl.inputs["Threshold"].default_value = threshold
    gl.inputs["Smoothness"].default_value = 0.6
    gl.inputs["Clamp"].default_value = True
    gl.inputs["Maximum"].default_value = 8.0
    gl.inputs["Strength"].default_value = strength
    gl.inputs["Size"].default_value = size
    out = ng.nodes.new("NodeGroupOutput")
    ng.links.new(rl.outputs["Image"], gl.inputs["Image"])
    ng.links.new(gl.outputs["Image"], out.inputs[0])
    scene.compositing_node_group = ng
    scene.render.use_compositing = True
