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

The tower is a real photograph, split into depth layers that move with parallax and are graded for the time of day: Day ≈ 1 pm, Evening ≈ 4–5 pm, Night ≈ 8–9 pm.

- **Photo:** "Singapore HDB number 87" by [Galen Crout](https://unsplash.com/photos/white-concrete-building-near-green-trees-under-white-clouds-during-daytime-Ps3ydSOH_0M) on Unsplash ([Unsplash License](https://unsplash.com/license)). It is credited in the page footer.
- **Floor calibration:** `elevation` in the project data (`packages/shared/src/mock/aravaliCrest.ts`).
  - Each facade face is a quad in photo pixels, plus the floor levels at its top and bottom edges.
  - A homography per face maps the pointer to a floor, and floors to highlight polygons.
  - For a new building: measure each visible face's corners on its top and bottom window rows, then set `levels`.
- **Layers** in `public/assets/hero/`:
  - `sky.webp`: sky plate with the building removed and extended to both sides
  - `building.webp`: cut-out
  - `windows.webp`: lit windows for night
  - `fg.webp`: trees and street lamps
  - `manifest.json`: placement of the layers
- **Re-bake the layers:**
  1. Put the original photo at `apps/web/.asset-src/hero/hero_c_orig.jpg`. This folder is git-ignored.
  2. Run `npm run dev` and open `/dev/bake-hero`.

  The retouch patches, masks and pole strokes live in `apps/web/src/dev/BakeHero.tsx`. The bake page and `apps/web/vite.bake.ts` are dev-only and left out of production builds.
- **Fly-in:** clicking a floor (or "Open floor") scales each layer about that floor at its own depth, then goes to `/floor/:n`. "Back" plays it in reverse.

## Build status

| Step | Screen | Status |
|------|--------|--------|
| 0 | Scaffold, design tokens, mock data | done |
| 1 | Tower: layered photo with depth, day/evening/night, floor hover + card, fly-in zoom | in review |
| 2 | Floor plan + fly-in transition | next |
| 3 | 3D unit dollhouse + specs | |
| 4 | 360° walkthrough | |
| 5 | Intro, enquiry, mobile, performance | |
| 6–8 | API, admin, deploy | |
