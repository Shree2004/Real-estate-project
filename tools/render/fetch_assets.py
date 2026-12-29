"""
Downloads the free (CC0) Poly Haven assets the room renders use into tools/render/cache/ph/.

    python -I tools/render/fetch_assets.py

Poly Haven (polyhaven.com) assets are public domain: no account, no cost, no credit required.
Already-downloaded files are skipped.
"""
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "cache", "ph")
UA = {"User-Agent": "re-render-tool"}

# Textures: base colour, normal (OpenGL), roughness at 2k.
TEXTURES = [
    "walnut_veneer",
    "white_oak_veneer",
    "rough_linen",
    "waffle_pique_cotton",
    "wool_boucle",
    "hessian_230",
    "white_plaster_02",
    "square_tiled_wall",
    "curly_teddy_natural",
    "velour_velvet",
    "cotton_jersey",
    "marble_01",
    # The amenity pictures (amenities.py).
    "wood_floor_deck",
    "leafy_grass",
    "rubberized_track",
    "granite_tile",
]
TEX_MAPS = {"Diffuse": "diff", "nor_gl": "nor", "Rough": "rough"}

# Models, as .blend files with their textures at 1k.
MODELS = [
    "potted_plant_01",
    "potted_plant_02",
    "potted_plant_04",
    "ceramic_vase_01",
    "ceramic_vase_02",
    "decorative_book_set_01",
    "wicker_basket_01",
    "planter_pot_clay",
    "brass_vase_01",
    "brass_vase_03",
    "ceramic_vase_03",
    "ceramic_vase_04",
    "ceiling_fan",
    "standing_picture_frame_01",
    "standing_picture_frame_02",
    "wooden_bowl_01",
    "wooden_bowl_02",
    "food_apple_01",
    "food_lime_01",
    "anthurium_botany_01",
    # The amenity pictures (amenities.py).
    "jacaranda_tree",
    "pachira_aquatica_01",
    "shrub_01",
    "shrub_04",
    "fern_02",
    "calathea_orbifolia_01",
    "modern_arm_chair_01",
    "mid_century_lounge_chair",
    "modern_ceiling_lamp_01",
    "outdoor_table_chair_set_01",
]

# The park seen from the low floors, and the late-afternoon sky (lighting every room, and seen
# from floor 6 up). The other two light the towers by day and at sunset (tower.py).
HDRIS = [("ballawley_park", "4k"), ("qwantani_late_afternoon_puresky", "4k"), ("kloofendal_48d_partly_cloudy_puresky", "4k"), ("qwantani_sunset_puresky", "4k")]

# Full-size sky pictures: the backdrop of the front page by day and at sunset (bake_hero.py).
SKIES = ["kloofendal_48d_partly_cloudy_puresky", "kloppenheim_06_puresky"]


def get(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req) as r, open(path + ".part", "wb") as f:
        while True:
            b = r.read(1 << 16)
            if not b:
                break
            f.write(b)
    os.replace(path + ".part", path)
    return True


def files(asset):
    req = urllib.request.Request(f"https://api.polyhaven.com/files/{asset}", headers=UA)
    with urllib.request.urlopen(req) as r:
        return json.load(r)


def main():
    total = 0
    for t in TEXTURES:
        info = files(t)
        for key, short in TEX_MAPS.items():
            f = info[key]["2k"]["jpg"]
            p = os.path.join(OUT, "tex", t, f"{short}.jpg")
            if get(f["url"], p):
                total += os.path.getsize(p)
        print("texture", t)
    for m in MODELS:
        info = files(m)
        b = info["blend"]["1k"]["blend"]
        base = os.path.join(OUT, "models", m)
        if get(b["url"], os.path.join(base, f"{m}.blend")):
            total += os.path.getsize(os.path.join(base, f"{m}.blend"))
        for rel, inc in b.get("include", {}).items():
            p = os.path.join(base, rel)
            if get(inc["url"], p):
                total += os.path.getsize(p)
        print("model", m)
    for h, res in HDRIS:
        info = files(h)
        f = info["hdri"][res]["hdr"]
        p = os.path.join(OUT, "hdri", f"{h}_{res}.hdr")
        if get(f["url"], p):
            total += os.path.getsize(p)
        print("hdri", h)
    for h in SKIES:
        p = os.path.join(OUT, "hdri", f"{h}.jpg")
        if get(files(h)["tonemapped"]["url"], p):
            total += os.path.getsize(p)
        print("sky", h)
    print(f"downloaded {total / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
