"""
The hero's scenery again for phones held upright: sky-<time>-p.webp and fg-<time>-p.webp, cut from
the finished pictures of bake_hero.py (which runs this at its end) to the strip such a screen can
ever show, at the detail it can show. Their places go into manifest.json under "phone"; HeroStage.tsx
takes them only where they cover the view.  Run:  python apps/web/scripts/phone_hero.py
"""

import json
import os

from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'assets', 'hero')
X, W = -0.2, 1.4  # the strip, in frame widths: both towers with half a small phone's screen either side
DETAIL = 1700  # px per frame width (the full pictures have 2245)


def main():
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    manifest['phone'] = {}
    for layer, q in (('sky', 86), ('fg', 82)):
        r = manifest[layer]
        for time in ('day', 'sunset', 'night'):
            full = Image.open(os.path.join(OUT, f'{layer}-{time}.webp'))
            k = full.width / r['w']
            box = ((X - r['x']) * k, 0, (X + W - r['x']) * k, full.height)
            name = f'{layer}-{time}-p.webp'
            full.resize((round(W * DETAIL), round(r['h'] * DETAIL)), Image.LANCZOS, box=box).save(os.path.join(OUT, name), quality=q, method=6)
            print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB, from', os.path.getsize(os.path.join(OUT, f'{layer}-{time}.webp')) // 1024)
        manifest['phone'][layer] = {**r, 'x': X, 'w': W}
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=2)


if __name__ == '__main__':
    main()
