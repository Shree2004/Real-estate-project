"""
Makes the page's files from the renders of amenities.py.

    python -P tools/render/publish_extras.py

    assets/amenities/<slug>.webp                the four amenity pictures
"""
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "cache", "out")
WEB = os.path.join(HERE, "..", "..", "apps", "web", "public", "assets")


def save(im, folder, name, quality):
    os.makedirs(os.path.join(WEB, folder), exist_ok=True)
    path = os.path.join(WEB, folder, f"{name}.webp")
    im.save(path, quality=quality, method=6)
    print(f"{folder}/{name}.webp {im.size[0]}x{im.size[1]} {os.path.getsize(path) >> 10} KB")


for n in ("clubhouse", "wellness", "outdoors", "everyday"):
    p = os.path.join(OUT, "amenities", f"{n}.png")
    if os.path.exists(p):
        save(Image.open(p).convert("RGB"), "amenities", n, 82)

# The rooms of the Residences panel: pictures taken in the walk-through (cache/checks/still-<type>-<room>.jpg,
# 1200 x 840: the page at /unit/<home>/walk/<room> with everything but the view hidden).
SHOTS = os.path.join(HERE, "cache", "checks")
for f in sorted(os.listdir(SHOTS)) if os.path.isdir(SHOTS) else []:
    if f.startswith("still-") and f.endswith(".jpg"):
        kind, room = f[6:-4].split("-", 1)
        save(Image.open(os.path.join(SHOTS, f)).convert("RGB").resize((1100, 770), Image.LANCZOS), f"rooms/{kind}", room, 78)
