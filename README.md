# Real-estate showcase platform

Interactive sales experience for builders and brokers: photoreal tower → floor plan → 3D unit → 360° walkthrough, with an admin panel at `/admin`.

**King Heights, Parel, is imaginary.** The building, its address, the places round it, the map, the prices and the availability are made up for the showcase, and the site says so on every page. Its words are in `packages/shared/src/mock/kingHeights.ts`, or in Settings once the API runs.

## Structure

```
apps/web         React + Vite (buyer site + /admin); react-three-fiber for the unit dollhouse
apps/api         Node + Fastify + Postgres: the homes, the enquiries and the logins
packages/shared  Shared types, selectors, roles and the sample project
```

## Run

```bash
npm install
npm run dev        # the site on http://localhost:5173 and its API
npm test           # the API's tests
npm run typecheck
```

## Admin panel

At `/admin`: homes, prices, statuses, home types, enquiries, settings, people and a list of every change. The first visit makes the Owner's login. How to use it, who may do what and how to put it online: [docs/admin-panel-plan.md](docs/admin-panel-plan.md). The server: [apps/api/README.md](apps/api/README.md).

The site asks the API for the project (`data/useProject.ts`). Without an API, or with no database behind it yet, it shows the sample project and its form says it is a demo; if the API is there but doesn't answer, it shows the last copy it had.

## Tower hero (front page)

Both towers are modelled in 3D from the developer's render (an artist's impression, noted in the page footer), rendered in Blender, and shown on their own solid shape in the browser, so the view can turn, lean and fly in with true depth and stay sharp. Three times of day: **Day** (about noon), **Sunset** (the default) and **Night**, with the homes lit.

- **The towers:** `tools/render/tower.py` builds each tower from edges measured in the render (`TOWERS`), and writes the pictures, the trees and roof garden as separate cards, and `towers.json`: the camera, the storey height and every block of each tower as boxes. In the browser `scene.ts` is that geometry (which floor is under the pointer, where a floor sits) and `towerGL.ts` draws the pictures back onto it from any angle (WebGL 2). Without WebGL 2 the page shows the same pictures flat. Every pane of glass leans a hair its own way and mirrors clouds only reflections see (`coated_glass`, `clouds`), and the stone is cut in panels, each with its own tone (`stone`).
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

  The towers take about 11 minutes on a laptop RTX 3050 (`--draft 1` for a quick look). `bake_hero.py` makes the sky and gardens from the render kept at `apps/web/.asset-src/hero/premium.webp`; by day the sky is the Poly Haven photograph that also lights the towers. Run `fetch_assets.py` (below) first; both scripts need Pillow and NumPy.
- **The page** is the picture, the tower in view standing in the middle of it, with dark glass floating over it: a tall panel at the left (`TowerSheet.tsx`) that also holds the hours of the day, and a scale of levels (`LevelScale.tsx`) whose ticks are level with the real floors. In windows under 860 px high the panel closes up (`short:` in `index.css`); on phones it lies along the bottom.
- **The other tower** is a touch out of focus, like the background of a photograph (`towerGL.ts: soft`; how much is `SOFT` in `HeroStage.tsx`). The focus passes over as the camera turns.
- **The panel** sums up the tower by home type; pointing at a floor lists its homes with their prices, the open ones linking straight to the 3D home. It keeps the last floor hovered and goes back to the summary on a click off the building.
- **Hover:** the camera follows the pointer a little and leans in (22%) on the hovered floor, whose band lights up round every face of the tower. The floor's card floats beside the tower, tied to its floor by a line (`FloorCard.tsx`); it steps round the tower arrow and drops the sizes where there is little room.
- **Turning:** the arrow swings the camera round a little until Tower B is in the middle. There the arrow points back, and the same move runs in reverse to Tower A.
- **Fly-in:** clicking a floor (or "See the floor plan") flies the camera in to that floor, turning to face it, then goes to `/floor/:n`. "Back" plays it in reverse.

## The panels: Residences, Location, Amenities

In `components/panels/`:

- **Residences**: tap a room on the plan to see inside it, then walk in. The pictures are taken in the walkthrough.
- **Location**: a live map of an imaginary city round the site. Pick a place and the view turns towards it, the way there lights up and a car drives it. `area.ts` is the geometry, `areaGL.ts` draws it (WebGL 2), `AreaMap.tsx` moves it. Without WebGL 2 the list of places stays.
- **Amenities**: a picture for each group of amenities, by its name (`/assets/amenities/<group>.webp`), and a sign for each amenity (`signs.tsx`).

The pictures come from Blender and the walkthrough:

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/amenities.py -- clubhouse
python -P tools/render/publish_extras.py
```

`amenities.py` takes one or more of `clubhouse`, `wellness`, `outdoors`, `everyday` (`kit.py` holds what the scenes share). Run one at a time: two together fill a 4 GB graphics card.

The map is imaginary. `python -P tools/map/imagine.py` makes up the whole city (coast, roads, metro lines, parks) and the way to each place, and writes `public/assets/map/map.json`; no real map data goes into it. The places are listed at the top of the script, by the same names as in `packages/shared/src/mock/kingHeights.ts`. `--look picture.png` also draws the city from above.

## Homes and floor plans

- **Every floor is the Tower A typical floor** from the builder's plan (`packages/shared/src/mock/layouts.ts`): homes 01 and 03 (3 BHK, 1,098 sq ft) either side of the core, home 02 (2 BHK, 812 sq ft) below the 30′ × 9′ lift lobby. The core has Staircase A, the fire exit over the fire lift, Staircase B and lifts 1–3.
- **Room sizes are the plan's labels.** The drawing is not to scale, so each room takes its labelled size and keeps its place in the arrangement. Furniture is read off the drawing and set into its room by where it sits in that room there, so the 2D plan and the 3D home show the same rooms and the same furniture.
- **Front door:** in the 3D home a brass door swings open as the home appears, with a "Front door" tag; on the floor plan it is drawn in brass with an "Entry" tag; the small plan marks it too.
- **Floor page:** the plan is the page, with glass at its edges: a bar with the way back and the floor above and below, the homes on the floor, and switches for what the plan shows, in the plan's own colours. Names on the plan are sized to the screen and left out where they'd be too small to read (`FloorPlan.tsx: fitText`).
- **3D home:** the same bar and panel with the home's type, price and rooms; the views, turning and north along the bottom; the small plan and the figure to drag into a room. No logo on the floor, home or walkthrough pages.
- **Home card on the plan:** stays put while the pointer is on it, waits a moment before switching to another home the pointer crosses, so "See this home" can always be reached.

## Walkthrough

- **One room at a time, from its doorway.** Each room is a photoreal render taken from just inside the door you'd come in by on the way from the front door (`walk.ts: doorViews`), looking into the room. You can turn 340° in every room, all but a sliver of the doorway at your back, and look up and down; the view always stays inside the render (`Panorama.tsx`). Toilets, kitchens and utility rooms are too small to see from their doorway, so there you stand where most of the room is in sight, with a wider view that also tilts nearly from floor to ceiling (`walk.ts: SMALL`, `LAT`). Doors standing open in the room are swung right back in its render, so doorways show through to the next room.
- **Walking.** Doorways in sight carry a marker; doorways round a corner, and the way back, sit at the side. Tap one and you walk there: the home is built in 3D from the same plan the renders come from, and each room's render is laid back onto it from the spot it was taken (`stroll.ts`), so you turn, walk through the doorway in true depth with a gentle step, and arrive exactly on the next room's render. Going back through a door behind you, you step back through it. The room tabs walk you there room by room; a room picked on the small plan takes you straight there. Mirrored homes (home 03) see the same renders flipped to match.
- **No waiting on pictures.** A full room picture is about 55 MB unpacked. A worker unpacks it into strips (`unpack.worker.ts`) and they go to the graphics card a few to a frame (`renders.ts`): at once for the room being walked into, in quiet moments for the rooms next door, so walking and looking round don't stall.
- **The view from your floor.** Clear windows are left transparent in the renders and filled by floor: the garden at tree height up to floor 5, then the front page's own forest, skyline and hills, further below from floor 20 (`walk.ts: outsideView`).
- **No balcony walkthrough.** Balconies are seen through their glass doors but aren't places to stand.

### Making the room renders

The renders are made offline with [Blender](https://www.blender.org) (free) from the same 3D build of the home as the dollhouse (`apps/web/src/features/unit/interior/build.ts`), in the sample flat's walnut, cane and linen. Textures, plants, books, vases, the ceiling fan, the garden and the sky are CC0 assets from [Poly Haven](https://polyhaven.com).

```powershell
python -I tools/render/fetch_assets.py
npx jiti tools/render/check-home.ts
npx jiti tools/render/export-home.ts
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/sky.py
python -P tools/render/outlook.py
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 3bhk --keep 1
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python tools/render/scene.py -- 2bhk --keep 1
python -P tools/render/publish.py
```

1. `fetch_assets.py` downloads the Poly Haven assets into `tools/render/cache/` (about 350 MB, not committed).
2. `export-home.ts` writes each home type's rooms, furniture, lights and doorway views to `tools/render/cache/<type>.json`.
   - Run `check-home.ts` first after any change to a plan (`packages/shared/src/mock/layouts.ts`). It walks both homes on paper and names what would be wrong in a real one: furniture overlapping, through a wall or across a door's swing or a window, a fridge, wardrobe or WC with no floor to stand on in front of it, a way through that is too narrow. `--map` also draws the plan in text.
3. `sky.py` renders the garden and the skies that light the rooms, one panorama per floor band, in about a minute. `outlook.py` then makes what the windows show above floor 5: the two sky pictures of the front page, mixed to an hour between day and sunset, wrapped round a full turn under the photographed sky, with the near treetops painted in from pieces of the same forest.
4. `scene.py` builds the scene and renders each room (Cycles, GPU, denoised) to `tools/render/cache/out/<type>/<room>.png`, clear glass left transparent, plus a small all-round render from the same spot (`<room>.all.png`) for walking.
   - `dress.py` furnishes it: bedding draped by a cloth simulation (kept in `cache/sim/`), soft cushions, pleated curtains, rugs, cove-lit ceilings, wall mouldings, prints, books, plants, a pressed steel sink. It keeps every piece's place and size from the plan. Only plants may move, by up to half a metre, so no leaf goes through a wall (`scene.py: stand`).
   - `finish.py` gives it the finish of a photograph: noise in every colour and polish, fine relief, shade where surfaces meet, light through curtains, leaves and china, a reflecting coat on the marble, light rippling off water (the brass urli, the showers), a lens that softens what is very close, and bloom.
   - Each room gets a soft late-afternoon sun through its own widest window; the sky is the same one the views use (`outside.py`).
   - Room names after the type render only those; `--samples 24 --ppd 4 --fill 0 --out <folder>` gives a quick preview, and `--crop x0,x1,y0,y1` (0-1) a detail at full quality.
   - `--keep 1` skips renders already done at full size, so an interrupted run carries on where it stopped. Move the old renders out of `cache/out/` first when re-rendering everything.
   - About 8 to 12 minutes a room on a laptop RTX 3050, so about 4 hours for both homes: keep the laptop plugged in.
5. `publish.py` grades the renders (`darkroom.py`; the towers get the same grade) and writes the images the site uses to `apps/web/public/walk/`, skipping those already published: WebP for the rooms (their glass transparent, its speckle settled: `clean`), JPEG for the garden.

Re-run steps 2–5 after changing a plan, the furniture or `build.ts` (step 3 only when the views change).

## Look

The admin panel is plain white and has its own colours, type (DM Sans) and tables in `src/admin/admin.css`, loaded with it only; the plan of a floor takes its light colours from there too (`--fp-…`).

Every panel of the site is dark glass: `.sheet` in `apps/web/src/index.css` holds its colours (`--s-…`), `.sheet-still` is the same without the live blur, for use over a picture that moves all the time. `components/controls.ts` has the two buttons, `components/PageBar.tsx` the bar, signs and switch that the pages share, and `components/Backdrop.tsx` the front page's sky, dim and out of focus, behind the plan and the 3D home.

## Type

Newsreader for headings, Albert Sans for everything else, DM Sans in the admin panel (`@fontsource-variable/newsreader`, `@fontsource-variable/albert-sans`, `@fontsource-variable/dm-sans`).

## Design tools

- [Hairline](https://github.com/lucasmarkes/hairline) (MIT): the line drawing of the lift.
- [Unslop](https://github.com/heydamir/unslop) (CC BY 4.0): the design method behind the pages, kept as a Claude Code skill in `.claude/skills/unslop`.

## Build status

| Step | Screen | Status |
|------|--------|--------|
| 0 | Scaffold, design tokens, mock data | done |
| 1 | Tower: two 3D towers, day/sunset/night, floor hover + card, fly-in zoom | done |
| 2 | Floor plan + fly-in transition | done |
| 3 | 3D unit dollhouse + specs | done |
| 4 | Walkthrough | done |
| 5 | Book a visit, mobile, performance, legal notices | done |
| 6 | API and database, on this computer | done |
| 7 | Admin panel | done |
| 8 | Online: the API on Vercel with a Neon database | code done; the steps in Vercel are in `docs/admin-panel-plan.md` |
