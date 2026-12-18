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
- **Fly-in:** clicking a floor (or "Open floor") scales each layer about that floor at its own depth, then goes to `/floor/:n`. "Back" plays it in reverse.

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
