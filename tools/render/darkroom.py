"""
The colour grade every published picture gets (publish.py, publish_tower.py), so rooms, their
small companions, the views from the windows and the towers all look like one set of photographs:

    a gentle S-curve         deeper shadows, cleaner lights
    split toning             shadows a touch cooler than the lights (the light itself is warm enough)
    clarity                  local contrast, so grain, weave and stone read
    sharpening               fine edges only, weak enough to leave no halos
"""

import numpy as np
from PIL import Image, ImageFilter


def soft(luma, alpha, radius, wrap):
    """The picture's brightness, blurred; clear glass is left out, and a full turn joins up."""
    pad = int(radius * 3) if wrap else 0

    def blur(v):
        im = Image.fromarray(np.clip(v * 255 + 0.5, 0, 255).astype(np.uint8))
        if pad:
            w, h = im.size
            big = Image.new("L", (w + 2 * pad, h))
            big.paste(im.crop((w - pad, 0, w, h)), (0, 0))
            big.paste(im, (pad, 0))
            big.paste(im.crop((0, 0, pad, h)), (w + pad, 0))
            im = big.filter(ImageFilter.GaussianBlur(radius)).crop((pad, 0, pad + w, h))
        else:
            im = im.filter(ImageFilter.GaussianBlur(radius))
        return np.asarray(im, np.float32) / 255

    if alpha is None:
        return blur(luma)
    return blur(luma * alpha) / np.maximum(blur(alpha), 0.02)


def grade(im, ppd=16.0, amount=1.0, wrap=False):
    """
    Grades an RGB or RGBA picture. ppd: pixels a degree, so that clarity and sharpening look the
    same at any size. wrap: the picture is a full turn, its left and right edges meeting.
    """
    px = np.asarray(im, np.float32) / 255
    rgb, a = px[..., :3], px[..., 3] if px.shape[2] == 4 else None
    rgb = rgb - amount * 0.13 * np.sin(2 * np.pi * rgb) / (2 * np.pi)
    y = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # Local contrast fades out in the deepest and brightest parts, where it would only clip.
    mid = 4 * y * (1 - y)
    d = 0.16 * (y - soft(y, a, 2.4 * ppd, wrap)) * mid
    if ppd >= 8:
        d = d + 0.45 * np.clip(y - soft(y, a, 0.075 * ppd, wrap), -0.08, 0.08)
    warm, cool = (y * y)[..., None], ((1 - y) ** 2)[..., None]
    rgb = rgb + amount * (d[..., None] + warm * np.array([0.002, 0.0, -0.003], np.float32) + cool * np.array([-0.005, 0.0, 0.007], np.float32))
    rgb = y[..., None] + (rgb - y[..., None]) * (1 + 0.05 * amount)
    out = rgb if a is None else np.dstack([rgb, a])
    return Image.fromarray(np.clip(out * 255 + 0.5, 0, 255).astype(np.uint8))
