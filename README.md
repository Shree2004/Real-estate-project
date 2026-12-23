# Real-estate showcase platform

Interactive sales experience for builders and brokers: photoreal tower → floor plan → 3D unit → 360° walkthrough, with an admin panel at `/admin`.

## Structure

```
apps/web         React + Vite (buyer site + /admin); react-three-fiber for the unit dollhouse
apps/api         Node + Fastify + Prisma on Neon (Step 6)
packages/shared  Shared types, selectors and mock project data
```

## Run

```bash
npm install
npm run dev        # http://localhost:5173
```

- `/admin` holds the admin panel (placeholder until Step 7).

## Tower hero (front page)

Both towers are modelled in 3D from the developer's render (an artist's impression, noted in the page footer), rendered in Blender, and shown on their own solid shape in the browser, so the view can turn, lean and fly in with true depth and stay sharp. Three times of day: **Day** (about noon, the default), **Sunset** and **Night**, with the homes lit.

- **The towers:** `tools/render/tower.py` builds each tower from edges measured in the render (`TOWERS`), and writes the pictures, the trees and roof garden as separate cards, and `towers.json`: the camera, the storey height and every block of each tower as boxes. In the browser `scene.ts` is that geometry (which floor is under the pointer, where a floor sits) and `towerGL.ts` draws the pictures back onto it from any angle (WebGL 2). Without WebGL 2 the page shows the same pictures flat.
- **Layers** in `public/assets/hero/`, each for `day`, `sunset` and `night`:
  - `<tower>-<time>.webp`: the tower, full size, and `-s.webp` at half size, which loads first
  - `<tower>-grove-<time>.webp`, `<tower>-roof-<time>.webp`: the trees at its foot and on its roof
  - `sky-<time>.webp`: sky, hills, city and a belt of trees; `fg-<time>.webp`: gardens, clubhouse and road; both widened sideways
  - `towers.json`, `manifest.json`: the geometry, and where the flat layers go
- **Making them again:**

  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/tower.py -- --time day,sunset,night
  python -P tools/render/publish_tower.py
  python apps/web/scripts/bake_hero.py
  ```

  The towers take about 45 minutes on a laptop RTX 3050 (`--draft 1` for a quick look). `bake_hero.py` makes the sky and gardens from the render kept at `apps/web/.asset-src/hero/premium.webp`; by day the sky is the Poly Haven photograph that also lights the towers. Run `fetch_assets.py` (below) first; both scripts need Pillow and NumPy.
- **Details panel:** shows the floor under the pointer, keeps the last one hovered, and goes back to the tower's summary on a click off the building.
- **Hover:** the camera follows the pointer a little and leans in (22%) on the hovered floor, whose band lights up round every face of the tower.
- **Turning:** the arrow swings the camera round a little until Tower B is in the middle. There the arrow points back, and the same move runs in reverse to Tower A.
- **Fly-in:** clicking a floor (or "Open floor") flies the camera in to that floor, turning to face it, then goes to `/floor/:n`. "Back" plays it in reverse.

## Homes and floor plans

- **Every floor is the Tower A typical floor** from the builder's plan (`packages/shared/src/mock/layouts.ts`): homes 01 and 03 (3 BHK, 1,098 sq ft) either side of the core, home 02 (2 BHK, 812 sq ft) below the 30′ × 9′ lift lobby. The core has Staircase A, the fire exit over the fire lift, Staircase B and lifts 1–3.
- **Room sizes are the plan's labels.** The drawing is not to scale, so each room takes its labelled size and keeps its place in the arrangement. Furniture is read off the drawing and set into its room by where it sits in that room there, so the 2D plan and the 3D home show the same rooms and the same furniture.
- **Front door:** in the 3D home a brass door swings open as the home appears, with an "Entrance" tag; on the floor plan it is drawn in brass with an ENTRY tag; the small plan marks it too.
- **Floor page panel:** folding glass sections for the homes on the floor, home types, availability and the floor at a glance. The 3D home's panel uses the same sections (the home, its rooms and its price). No logo on the floor, home or walkthrough pages.
- **Home card on the plan:** stays put while the pointer is on it, waits a moment before switching to another home the pointer crosses, so "View home" can always be reached.

## Walkthrough

- **One room at a time, from its doorway.** Each room is a photoreal render taken from just inside the door you'd come in by on the way from the front door (`walk.ts: doorViews`), looking into the room. You can turn about 180° in the toilets, utility and kitchen and about 270° in the bedrooms, living, dining, hall and foyer, and look a little up and down; the view always stays inside the render (`Panorama.tsx`). Doors standing open in the room are swung right back in its render, so doorways show through to the next room.
- **Walking.** Doorways in sight carry a marker; doorways round a corner, and the way back, sit at the side. Tap one and you walk there: the home is built in 3D from the same plan the renders come from, and each room's render is laid back onto it from the spot it was taken (`stroll.ts`), so you turn, walk through the doorway in true depth with a gentle step, and arrive exactly on the next room's render. Going back through a door behind you, you step back through it. The room tabs walk you there room by room; a room picked on the small plan takes you straight there. Mirrored homes (home 03) see the same renders flipped to match.
- **The view from your floor.** Clear windows are left transparent in the renders and filled by floor: the garden at tree height up to floor 5, open sky over the city from floor 6, the city further below from floor 20 (`walk.ts: outsideView`).
- **No balcony walkthrough.** Balconies are seen through their glass doors but aren't places to stand.

### Making the room renders

The renders are made offline with [Blender](https://www.blender.org) (free) from the same 3D build of the home as the dollhouse (`apps/web/src/features/unit/interior/build.ts`), in the sample flat's walnut, cane and linen. Textures, plants, books, vases, the ceiling fan, the garden and the sky are CC0 assets from [Poly Haven](https://polyhaven.com).

```powershell
python -I tools/render/fetch_assets.py
npx jiti tools/render/export-home.ts
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/sky.py
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 3bhk --keep 1
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 2bhk --keep 1
python -P tools/render/publish.py
```

1. `fetch_assets.py` downloads the Poly Haven assets into `tools/render/cache/` (about 350 MB, not committed).
2. `export-home.ts` writes each home type's rooms, furniture, lights and doorway views to `tools/render/cache/<type>.json`.
3. `sky.py` renders what the windows look out on, one panorama per floor band (`garden`, `sky-mid`, `sky-high`): about a minute.
4. `scene.py` builds the scene and renders each room (Cycles, GPU, denoised) to `tools/render/cache/out/<type>/<room>.png`, clear glass left transparent, plus a small all-round render from the same spot (`<room>.all.png`) for walking.
   - `dress.py` furnishes it: bedding draped by a cloth simulation (kept in `cache/sim/`), soft cushions, pleated curtains, rugs, cove-lit ceilings, wall mouldings, prints, books, plants, a pressed steel sink. It keeps every piece's place and size from the plan. Only plants may move, by up to half a metre, so no leaf goes through a wall (`scene.py: stand`).
   - Each room gets the sun through its own widest window; the sky is the same one the views use (`outside.py`).
   - Room names after the type render only those; `--samples 24 --ppd 4 --fill 0 --out <folder>` gives a quick preview, and `--crop x0,x1,y0,y1` (0-1) a detail at full quality.
   - `--keep 1` skips renders already done at full size, so an interrupted run carries on where it stopped. Move the old renders out of `cache/out/` first when re-rendering everything.
   - About 9 to 15 minutes a room on a laptop RTX 3050, so 3 to 4 hours for both homes: keep the laptop plugged in.
5. `publish.py` writes the images the site uses to `apps/web/public/walk/`: WebP for the rooms (with their transparent glass), JPEG for the views.

Re-run steps 2–5 after changing a plan, the furniture or `build.ts` (step 3 only when the views change).

## Type

Prata for headings, Karla for everything else (`@fontsource/prata`, `@fontsource-variable/karla`).

## Build status

| Step | Screen | Status |
|------|--------|--------|
| 0 | Scaffold, design tokens, mock data | done |
| 1 | Tower: two 3D towers, day/sunset/night, floor hover + card, fly-in zoom | done |
| 2 | Floor plan + fly-in transition | done |
| 3 | 3D unit dollhouse + specs | done |
| 4 | Walkthrough | done; new room renders and a 320° turn in progress |
| 5 | Book a visit, mobile, performance, legal notices | done |
| 6–8 | API, admin, deploy | planned: `docs/admin-panel-plan.md` |
