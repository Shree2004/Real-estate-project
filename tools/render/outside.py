"""
The world outside the windows, shared by scene.py (which lights every room with it) and sky.py
(which renders what the windows look out on, one view per floor band).

Rooms are lit by a hazy late-afternoon sky (Poly Haven's qwantani_late_afternoon_puresky), its
lower half swapped for dim ground far below, as from a high floor. The renders leave the view
through clear glass transparent; the walk-through fills it from sky.py's views by floor.
"""
import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
HDRI = os.path.join(HERE, "cache", "ph", "hdri")

# Midday, for the towers by day (tower.py).
DAY = "kloofendal_48d_partly_cloudy_puresky_4k.hdr"
SKY = "qwantani_late_afternoon_puresky_4k.hdr"
GARDEN = "ballawley_park_4k.hdr"
# Both turned so the sun stands at a bearing of about 86° (east), 19° up.
SKY_TURN = 140.0
GARDEN_TURN = 140.0
EXPOSURE = 1.1


def horizon(path):
    """The sky's average colour just above the horizon (1–4° up), linear RGB."""
    import numpy as np

    im = bpy.data.images.load(path, check_existing=True)
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    lo = int(h * (0.5 + 1 / 180))
    hi = int(h * (0.5 + 4 / 180))
    return tuple(float(c) for c in px[lo:hi, :, :3].reshape(-1, 3).mean(axis=0))


def world(scene, name, turn, strength=1.0, ground=None, most=None):
    """An HDRI sky turned `turn` degrees. With `ground` (linear RGB), everything below the
    horizon is replaced by it, blended over the last degree. `most` caps its brightness, to leave
    the sun itself to a lamp."""
    w = bpy.data.worlds.new(name)
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(os.path.join(HDRI, name), check_existing=True)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(turn))
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs[0], env.inputs["Vector"])
    col = env.outputs[0]
    if most:
        cap = nt.nodes.new("ShaderNodeVectorMath")
        cap.operation = "MINIMUM"
        cap.inputs[1].default_value = (most, most, most)
        nt.links.new(col, cap.inputs[0])
        col = cap.outputs[0]
    if ground is not None:
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        # 0 at and above the horizon, 1 from a degree below it.
        f = nt.nodes.new("ShaderNodeMapRange")
        f.inputs["From Min"].default_value = 0.0
        f.inputs["From Max"].default_value = -math.sin(math.radians(1.0))
        nt.links.new(sep.outputs["Z"], f.inputs["Value"])
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        nt.links.new(f.outputs[0], mx.inputs[0])
        nt.links.new(col, mx.inputs[6])
        mx.inputs[7].default_value = tuple(ground) + (1.0,)
        col = mx.outputs[2]
    nt.links.new(col, bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    nt.links.new(bg.outputs[0], out.inputs["Surface"])
    return w


def sky_light(scene):
    """The rooms' daylight: the sky, with sunlit ground far below (about a fifth as bright as
    the horizon, a little green)."""
    hz = horizon(os.path.join(HDRI, SKY))
    ground = (hz[0] * 0.17, hz[1] * 0.19, hz[2] * 0.15)
    return world(scene, SKY, SKY_TURN, 1.0, ground, most=30.0)


def look(scene):
    """The colour handling every render shares, so the views match the rooms they fill."""
    scene.view_settings.view_transform = "AgX"
    for name in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            scene.view_settings.look = name
            break
        except Exception:
            pass
    scene.view_settings.exposure = EXPOSURE


def cycles(scene, samples):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    cy = scene.cycles
    cy.device = "GPU"
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.012
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.denoising_use_gpu = True
    except Exception:
        pass
    try:
        cy.denoising_quality = "HIGH"
    except Exception:
        pass
    return cy
