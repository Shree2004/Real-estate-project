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

The towers come from the developer's render (an artist's impression, noted in the page footer), split into depth layers that move with parallax. Three times of day: **Day** (about 11:30 am – 12:30 pm, the default), **Sunset**, the render as made, and **Night**, with the lit windows glowing. Day is baked from the render: a clear midday sky with the same clouds, neutral light on the facades, the glowing windows turned back into glass, greener trees.

- **Floor calibration:** `elevations` in the project data (`packages/shared/src/mock/aravaliCrest.ts`), in frame px (the render cropped to a 1122 px square).
  - One face per block of each tower, a quad with the floor levels at its top and bottom edges, fitted to that block's own floor slabs. The central block comes first and numbers the floors (Tower A 42, Tower B 32; the crowns above are not homes). The side blocks are marked `follows`: their storeys don't quite line up with the centre's, so a floor's band on a side block is that block's storey at the same height.
  - A homography per face maps the pointer to a floor, and floors to highlight bands, clipped to the tower's outline.
  - Every tower is drawn centred on the same spot (Tower B is moved left by 328 px); its `offset` in the manifest says where it stands in the render.
- **Layers** in `public/assets/hero/`:
  - `sky.webp`: sky, hills and city with the towers removed, extended to both sides
  - `tower-a.webp`, `tower-b.webp`: cut-outs; `*-lights.webp`: their lit windows, for night
  - `*-day.webp`: sky, towers and foreground at about noon (`dayFile` in the manifest)
  - `fg.webp`: trees, clubhouse and road as in the render, widened sideways with trees only; `fg-lights.webp`: its lights at night
  - `manifest.json`: placement of the layers
- **Re-bake the layers:**
  1. The render is kept at `apps/web/.asset-src/hero/premium.webp` (replace it to bake a new one).
  2. Run `python apps/web/scripts/bake_hero.py` (needs Pillow and NumPy).

  The tower edges, roof lines, tree line, sun and lamp positions are measured constants at the top of the script.
- **Details panel:** shows the floor under the pointer, keeps the last one hovered, and goes back to the tower's summary on a click off the building.
- **Hover:** the view leans in (22%) on the hovered floor, so a floor on a 40-storey tower is easy to pick out. The layers are only promoted for animation while they move, so the towers are repainted sharp once the zoom settles.
- **Turning:** the arrow turns the camera a little to the right, panning across the render until Tower B is in the middle (trees and sky slide a touch more and less while it moves, for depth). There the arrow points back, and the same pan runs in reverse to Tower A.
- **Fly-in:** clicking a floor (or "Open floor") scales each layer about that floor at its own depth, then goes to `/floor/:n`. "Back" plays it in reverse. A mouse click opens the floor that is lit and named on screen.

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

The renders are made offline with [Blender](https://www.blender.org) (free) from the same 3D build of the home as the dollhouse (`apps/web/src/features/unit/interior/build.ts`), in the sample flat's walnut, cane and linen. Textures, the potted plants, the garden and the sky are CC0 assets from [Poly Haven](https://polyhaven.com).

```powershell
python -I tools/render/fetch_assets.py
npx jiti tools/render/export-home.ts
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/sky.py
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 3bhk --keep 1
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 2bhk --keep 1
python -P tools/render/publish.py
```

1. `fetch_assets.py` downloads the Poly Haven assets into `tools/render/cache/` (about 250 MB, not committed).
2. `export-home.ts` writes each home type's rooms, furniture, lights and doorway views to `tools/render/cache/<type>.json`.
3. `sky.py` renders what the windows look out on, one panorama per floor band (`garden`, `sky-mid`, `sky-high`): about a minute.
4. `scene.py` builds the scene and renders each room (Cycles, GPU, denoised) to `tools/render/cache/out/<type>/<room>.png`, clear glass left transparent, plus a small all-round render from the same spot (`<room>.all.png`) for walking. Rooms are lit by the same sky (`outside.py`); cushions, mattresses and upholstery get real rounded edges. Add room names after the type to render only those; `--samples 24 --ppd 3` gives a quick preview. `--keep 1` skips renders already done at full size, so an interrupted run (a restart, say) carries on where it stopped; move the old renders out of `cache/out/` first when re-rendering everything. About 4–5 minutes a room at full quality on a laptop RTX 3050: keep the laptop plugged in.
5. `publish.py` writes the images the site uses to `apps/web/public/walk/`: WebP for the rooms (with their transparent glass), JPEG for the views.

Re-run steps 2–5 after changing a plan, the furniture or `build.ts` (step 3 only when the views change).

## Type

Prata for headings, Karla for everything else (`@fontsource/prata`, `@fontsource-variable/karla`).

## Build status

| Step | Screen | Status |
|------|--------|--------|
| 0 | Scaffold, design tokens, mock data | done |
| 1 | Tower: layered render with depth, day/sunset/night, floor hover + card, fly-in zoom | in review |
| 2 | Floor plan + fly-in transition | next |
| 3 | 3D unit dollhouse + specs | |
| 4 | 360° walkthrough | |
| 5 | Intro, enquiry, mobile, performance | |
| 6–8 | API, admin, deploy | |
