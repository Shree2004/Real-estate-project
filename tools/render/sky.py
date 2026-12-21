"""
Renders what the windows look out on, as full panoramas the walk-through shows through every
window (the room renders leave clear glass transparent):

    garden     floors 1–5: the garden at tree height
    sky-mid    floors 6–19: about 38 m up, over lawns, a green suburb and a few towers in the haze
    sky-high   floor 20 up: about 95 m up, the same land further below

    blender -b --factory-startup --python tools/render/sky.py -- [garden sky-mid sky-high]
        [--width 4096] [--samples 64]

Renders go to tools/render/cache/out/outside/<name>.png (publish.py makes them JPEGs).
"""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import outside  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
opts = {"width": 4096, "samples": 64}
names = []
i = 0
while i < len(argv):
    if argv[i].startswith("--"):
        opts[argv[i][2:]] = argv[i + 1]
        i += 2
    else:
        names.append(argv[i])
        i += 1
names = names or ["garden", "sky-mid", "sky-high"]
WIDTH = int(opts["width"])
OUT = os.path.join(outside.HERE, "cache", "out", "outside")
os.makedirs(OUT, exist_ok=True)
HEIGHTS = {"sky-mid": 38.0, "sky-high": 95.0}


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[k : k + 2], 16) / 255 for k in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def hazed(name, surface, haze, reach):
    """A material whose surface fades into the horizon's haze with distance (aerial perspective)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nodes, links = nt.nodes, nt.links
    out = nodes["Material Output"]
    bsdf = nodes["Principled BSDF"]
    surface(nt, bsdf)
    cam = nodes.new("ShaderNodeCameraData")
    f = nodes.new("ShaderNodeMath")
    f.operation = "MULTIPLY"
    f.inputs[1].default_value = -1.0 / reach
    links.new(cam.outputs["View Distance"], f.inputs[0])
    e = nodes.new("ShaderNodeMath")
    e.operation = "EXPONENT"
    links.new(f.outputs[0], e.inputs[0])
    k = nodes.new("ShaderNodeMath")
    k.operation = "SUBTRACT"
    k.inputs[0].default_value = 1.0
    links.new(e.outputs[0], k.inputs[1])
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = tuple(haze) + (1.0,)
    em.inputs["Strength"].default_value = 1.0
    mix = nodes.new("ShaderNodeMixShader")
    links.new(k.outputs[0], mix.inputs[0])
    links.new(bsdf.outputs[0], mix.inputs[1])
    links.new(em.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs["Surface"])
    return m


def land(nt, bsdf):
    """City blocks between roads: parks, tree cover, paving and dry ground, with soft edges."""
    nodes, links = nt.nodes, nt.links
    tc = nodes.new("ShaderNodeTexCoord")
    warp = nodes.new("ShaderNodeTexNoise")
    warp.inputs["Scale"].default_value = 1 / 900
    links.new(tc.outputs["Object"], warp.inputs["Vector"])
    wv = nodes.new("ShaderNodeVectorMath")
    wv.operation = "MULTIPLY_ADD"
    wv.inputs[1].default_value = (60, 60, 0)
    links.new(warp.outputs["Color"], wv.inputs[0])
    links.new(tc.outputs["Object"], wv.inputs[2])
    # Blocks 120–170 m, roads between them.
    br = nodes.new("ShaderNodeTexBrick")
    br.offset = 0.35
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = 170
    br.inputs["Row Height"].default_value = 120
    br.inputs["Mortar Size"].default_value = 7
    br.inputs["Mortar Smooth"].default_value = 0.3
    br.inputs["Bias"].default_value = 0.0
    br.inputs["Color1"].default_value = (0, 0, 0, 1)
    br.inputs["Color2"].default_value = (1, 1, 1, 1)
    links.new(wv.outputs[0], br.inputs["Vector"])
    # What each block is: by a noise of its own.
    n = nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 1 / 220
    n.inputs["Detail"].default_value = 10
    n.inputs["Roughness"].default_value = 0.62
    links.new(wv.outputs[0], n.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.32
    cr.elements[0].color = srgb("#263a20")
    cr.elements[1].position = 0.74
    cr.elements[1].color = srgb("#8a8274")
    for pos, c in ((0.44, "#3c5230"), (0.54, "#55633d"), (0.64, "#77735f")):
        e = cr.elements.new(pos)
        e.color = srgb(c)
    links.new(n.outputs["Fac"], ramp.inputs[0])
    road = nodes.new("ShaderNodeMix")
    road.data_type = "RGBA"
    links.new(br.outputs["Fac"], road.inputs[0])
    links.new(ramp.outputs[0], road.inputs[6])
    road.inputs[7].default_value = srgb("#5d5c5a")
    # The society's own grounds, the first 250 m: lawns under trees.
    near = nodes.new("ShaderNodeVectorMath")
    near.operation = "LENGTH"
    links.new(tc.outputs["Object"], near.inputs[0])
    k = nodes.new("ShaderNodeMapRange")
    k.inputs["From Min"].default_value = 260
    k.inputs["From Max"].default_value = 200
    links.new(near.outputs["Value"], k.inputs["Value"])
    trees = nodes.new("ShaderNodeTexNoise")
    trees.inputs["Scale"].default_value = 1 / 14
    trees.inputs["Detail"].default_value = 6
    links.new(tc.outputs["Object"], trees.inputs["Vector"])
    tr = nodes.new("ShaderNodeValToRGB")
    # Mostly lawn, with clumps of trees where the noise dips.
    tr.color_ramp.elements[0].position = 0.36
    tr.color_ramp.elements[0].color = srgb("#22361b")
    tr.color_ramp.elements[1].position = 0.43
    tr.color_ramp.elements[1].color = srgb("#647c46")
    links.new(trees.outputs["Fac"], tr.inputs[0])
    lawn = nodes.new("ShaderNodeMix")
    lawn.data_type = "RGBA"
    links.new(k.outputs[0], lawn.inputs[0])
    links.new(road.outputs[2], lawn.inputs[6])
    links.new(tr.outputs[0], lawn.inputs[7])
    links.new(lawn.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95


def facade(nt, bsdf):
    """Each building its own pale colour, with bands of windows 3 m floor to floor."""
    nodes, links = nt.nodes, nt.links
    tc = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc.outputs["Object"], sep.inputs[0])
    add = nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    links.new(sep.outputs["X"], add.inputs[0])
    links.new(sep.outputs["Y"], add.inputs[1])
    vec = nodes.new("ShaderNodeCombineXYZ")
    links.new(add.outputs[0], vec.inputs["X"])
    links.new(sep.outputs["Z"], vec.inputs["Y"])
    wall = nodes.new("ShaderNodeAttribute")
    wall.attribute_name = "wall"
    br = nodes.new("ShaderNodeTexBrick")
    br.offset = 0.0
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = 2.6
    br.inputs["Row Height"].default_value = 3.0
    br.inputs["Mortar Size"].default_value = 0.55
    br.inputs["Color1"].default_value = srgb("#232a33")
    br.inputs["Color2"].default_value = srgb("#353f4b")
    links.new(wall.outputs["Color"], br.inputs["Mortar"])
    links.new(vec.outputs[0], br.inputs["Vector"])
    links.new(br.outputs["Color"], bsdf.inputs["Base Color"])
    r = nodes.new("ShaderNodeMapRange")
    r.inputs["To Min"].default_value = 0.2
    r.inputs["To Max"].default_value = 0.85
    links.new(br.outputs["Fac"], r.inputs["Value"])
    links.new(r.outputs[0], bsdf.inputs["Roughness"])


WALLS = ["#cfc6b6", "#bdb3a3", "#d8d0c2", "#b9ae9c", "#c7bfb3", "#a89f92", "#d3c3ad", "#c2b8aa"]


def city(haze, cam_h):
    """Ground to the horizon: the society's lawns, then houses, blocks and a few towers in the haze."""
    bpy.ops.mesh.primitive_plane_add(size=120000, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.data.materials.append(hazed("land", land, haze, 2400.0))
    mat = hazed("facade", facade, haze, 2400.0)
    rng = random.Random(7)
    import bmesh

    bm = bmesh.new()
    col = bm.loops.layers.color.new("wall")
    placed = []
    # (count, nearest, furthest, size) for towers, blocks and houses.
    kinds = [(70, 700, 7000, "tower"), (700, 320, 8000, "block"), (2600, 280, 6000, "house")]
    todo = [k for n, lo, hi, k in kinds for _ in range(n)]
    reach = {k: (lo, hi) for n, lo, hi, k in kinds}
    for kind in todo:
        lo, hi = reach[kind]
        d = lo * (hi / lo) ** rng.random()
        a = rng.random() * 2 * math.pi
        x, y = d * math.sin(a), d * math.cos(a)
        if kind == "tower":
            w, l, h = rng.uniform(20, 32), rng.uniform(20, 32), rng.uniform(55, 120)
        elif kind == "block":
            w, l, h = rng.uniform(15, 45), rng.uniform(15, 55), rng.uniform(10, 24)
        else:
            w, l, h = rng.uniform(9, 16), rng.uniform(10, 20), rng.uniform(6, 12)
        if any(abs(x - px) < (w + pw) * 0.6 and abs(y - py) < (l + pl) * 0.6 for px, py, pw, pl in placed[-400:]):
            continue
        placed.append((x, y, w, l))
        rot = rng.choice((0.0, 0.0, math.pi / 2, rng.uniform(0, math.pi)))
        c = srgb(rng.choice(WALLS))
        shade = rng.uniform(0.85, 1.05)
        c = (c[0] * shade, c[1] * shade, c[2] * shade, 1.0)
        m = bmesh.ops.create_cube(bm, size=1.0)
        cs, sn = math.cos(rot), math.sin(rot)
        for vt in m["verts"]:
            vx, vy, vz = vt.co.x * w, vt.co.y * l, (vt.co.z + 0.5) * h
            vt.co = (x + vx * cs - vy * sn, y + vx * sn + vy * cs, vz)
            for lp in vt.link_loops:
                lp[col] = c
    me = bpy.data.meshes.new("city")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("city", me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat)
    print(f"  {len(placed)} buildings", flush=True)


for name in names:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    outside.cycles(scene, int(opts["samples"]))
    outside.look(scene)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = WIDTH // 2
    scene.render.resolution_percentage = 100
    cd = bpy.data.cameras.new("view")
    cd.type = "PANO"
    cd.panorama_type = "EQUIRECTANGULAR"
    cd.longitude_min, cd.longitude_max = -math.pi, math.pi
    cd.latitude_min, cd.latitude_max = -math.pi / 2, math.pi / 2
    cd.clip_end = 100000
    cam = bpy.data.objects.new("view", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Facing north (bearing 0) at the image's centre, east to the right: the walk-through's
    # convention for every render.
    cam.rotation_euler = (math.radians(90), 0, 0)
    if name == "garden":
        outside.world(scene, outside.GARDEN, outside.GARDEN_TURN)
        cam.location = (0, 0, 1.6)
    else:
        outside.world(scene, outside.SKY, outside.SKY_TURN)
        hz = outside.horizon(os.path.join(outside.HDRI, outside.SKY))
        city(hz, HEIGHTS[name])
        cam.location = (0, 0, HEIGHTS[name])
    scene.render.filepath = os.path.join(OUT, f"{name}.png")
    print(f"rendering {name}", flush=True)
    bpy.ops.render.render(write_still=True)
print("done", flush=True)
