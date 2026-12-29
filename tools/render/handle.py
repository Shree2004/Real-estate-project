"""
The brass door handle of the opening animation (apps/web/src/features/tower/opening/): a round
rose and a lever, straight on, in two layers so that the door tag can hang between them.

    blender -b --factory-startup --python tools/render/handle.py -- [--px 1600] [--samples 200]

Renders tools/render/cache/out/handle/rose.png and lever.png: the same frame, clear all round, each
with the soft shadow it throws on what is behind it. publish_extras.py makes the page's files.

The frame is 200 mm wide and 100 mm high; the rose's middle is 45 mm from the left, 50 mm down.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import *  # noqa: E402,F403

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
opts = {"px": 1600, "samples": 200, "out": os.path.join(HERE, "cache", "out", "handle")}
while argv:
    a = argv.pop(0)
    opts[a[2:]] = argv.pop(0)

# One unit is 10 mm here, so that light and shadow keep an easy scale. The door is the plane z = 0.
s = begin()


def brass():
    m = Nodes("brass")
    m.set(Metallic=1.0, Base_Color=srgb("#dcbd85"))
    # Brushed lightly along the lever, and handled: the polish is not even.
    brush = m.noise(9, 3, (0.35, 14, 14))
    worn = m.noise(0.5, 4)
    m.set(Roughness=m.math("MULTIPLY_ADD", worn, 0.14, m.math("MULTIPLY_ADD", brush, 0.05, 0.17)))
    m.bump(brush, 0.035, 0.01)


brass()
plain("dark", "#1c1712", 0.5, 0.6)


def layer(what):
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    if what == "rose":
        lathe("brass", (0, 0, 0), [(0, 0), (2.62, 0), (2.62, 0.35), (2.5, 0.55), (2.28, 0.64), (2.05, 0.6), (1.95, 0.56), (1.32, 0.56), (1.26, 0.62), (1.2, 0.62)], 160)
        lathe("dark", (0, 0, 0.5), [(1.24, 0), (1.24, 0.08), (0, 0.08)], 96)
        ground = 0.0
    else:
        # The neck, and the lever swept out of it: round at the turn, then flatter and narrower.
        lathe("brass", (0, 0, 0.3), [(1.05, 0), (1.05, 1.5), (1.12, 1.7), (1.12, 1.9)], 96)
        n, k = 120, 56
        v, f = [], []
        for i in range(n + 1):
            t = i / n
            x = -1.15 + 14.6 * t
            y = 0.62 * math.sin(math.pi * t**0.8) - 0.75 * t**2.4 + 0.1
            z = 2.35 + 0.35 * math.sin(math.pi * t) - 0.35 * t**2
            end = min(1.0, math.sqrt(max(0.0, 1 - (1 - min(1, t / 0.085)) ** 2)))
            tip = math.sqrt(max(0.0, 1 - max(0.0, (t - 0.965) / 0.035) ** 2))
            high = (1.36 - 0.86 * t**0.85) * end * tip
            deep = (0.95 - 0.45 * t) * end * tip
            for j in range(k):
                a = 2 * math.pi * j / k
                p = 2.12
                c, q = math.cos(a), math.sin(a)
                v.append((x, y + high * math.copysign(abs(c) ** (2 / p), c), z + deep * math.copysign(abs(q) ** (2 / p), q)))
        for i in range(n):
            f += [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for j in range(k)]
        f += [tuple(range(k))[::-1], tuple(n * k + j for j in range(k))]
        ob = mesh("lever", v, f, "brass", smooth=True)
        ob.data.flip_normals()
        ground = 0.62
    # What is behind only shows the shadow on it.
    plain("shadow", "#ffffff", 1.0)
    g = mesh("behind", [(-30, -30, ground), (40, -30, ground), (40, 30, ground), (-30, 30, ground)], [(0, 1, 2, 3)], "shadow")
    g.is_shadow_catcher = True
    # A studio: a broad soft light above left, a strip below, and dark cards for the brass to hold.
    w = bpy.data.worlds.new("studio")
    s.world = w
    w.use_nodes = True
    # Light above, dark below, as in a room: that is what gives brass its long bright and dark bands.
    nt = w.node_tree
    sep, ramp = nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(nt.nodes.new("ShaderNodeTexCoord").outputs["Generated"], sep.inputs[0])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -1
    nt.links.new(sep.outputs["Y"], mr.inputs["Value"])
    nt.links.new(mr.outputs[0], ramp.inputs[0])
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.18, (0.30, 0.25, 0.2, 1)
    el[1].position, el[1].color = 1.0, (0.75, 0.74, 0.74, 1)
    for at, c in ((0.36, (0.1, 0.08, 0.07, 1)), (0.52, (0.55, 0.5, 0.45, 1)), (0.68, (1.25, 1.2, 1.12, 1)), (0.82, (0.9, 0.88, 0.85, 1))):
        ramp.color_ramp.elements.new(at).color = c
    nt.links.new(ramp.outputs[0], nt.nodes["Background"].inputs[0])
    nt.nodes["Background"].inputs[1].default_value = 0.75
    lamp("AREA", (-9, 15, 22), 3000, "#fff4e4", 14, (2, 0, 0), wide=10)
    lamp("AREA", (14, 9, 12), 1100, "#ffe9cf", 12, (5, 0, 1), wide=1.6)
    lamp("AREA", (5, -12, 7), 420, "#ffd9ab", 16, (5, 0, 1.5), wide=1.2)
    for a in ((-20, 30, 3.0, 3.3, 9, 9.2), (-20, 30, -7.5, -3.4, 8, 8.2)):
        c = box("dark", *a, 0)
        c.visible_camera = c.visible_shadow = c.visible_diffuse = False
    cd = bpy.data.cameras.new("view")
    cd.type, cd.ortho_scale = "ORTHO", 20
    cam = link(bpy.data.objects.new("view", cd))
    cam.location = (5.5, 0, 60)
    s.camera = cam
    W = int(opts["px"])
    shoot(os.path.join(opts["out"], f"{what}.png"), W, W // 2, int(opts["samples"]), exposure=0.25, kelvin=6300, clear=True)


for what in ("rose", "lever"):
    layer(what)
print("rendered handle", flush=True)
