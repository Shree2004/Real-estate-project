/**
 * Plans in real feet, the way a blueprint is traced.
 *
 * A home's layout is drawn once per home type, in its own frame: x to the
 * right, y down the page (north up), in feet. Rooms are outlines of any shape;
 * walls run along the room edges; doors and windows sit on those walls.
 * A floor plate says where each home sits on the floor (and whether it is
 * mirrored), so one traced layout serves every home of that type.
 *
 * The admin panel's floor-plan editor (Step 7) will write exactly this; the
 * 2D floor plan and the 3D home are both drawn from it.
 */

/** A point in feet. */
export type Pt = [number, number];
export type Side = 'top' | 'right' | 'bottom' | 'left';

export type RoomKind = 'bedroom' | 'living' | 'kitchen' | 'bath' | 'foyer' | 'study' | 'outdoor';

export interface LayoutRoom {
  name: string;
  kind: RoomKind;
  /** Corners in order (clockwise or not), in feet. */
  outline: Pt[];
  /** The size to quote (feet along x and y), when it isn't simply that of the outline. */
  size?: [number, number];
}

export interface Opening {
  /** door: hinged door · entry: the front door · open: a passage with no door · window · slider: glass door to a balcony. */
  kind: 'door' | 'entry' | 'open' | 'window' | 'slider';
  /** The two ends, both on the same wall line. */
  a: Pt;
  b: Pt;
  /** A door's hinged end, so it opens back against the nearest wall. */
  hinge?: 'a' | 'b';
}

export interface UnitLayout {
  /** Width and depth of the home's outline, in feet. */
  size: [number, number];
  /** Rooms inside the home. */
  rooms: LayoutRoom[];
  /** Balconies and terraces, outside the outline. */
  outdoor: LayoutRoom[];
  openings: Opening[];
  /** Wall thickness (outer, inner) and ceiling height, in feet. */
  walls: { outer: number; inner: number; height: number };
  /** Thick structural walls and columns (the solid grey blocks of the plan), full height. */
  solids?: Box[];
  /** Open service ducts (the crossed boxes of the plan). */
  shafts?: Box[];
  /** Furniture and fittings where the plan draws them; without it each room is furnished on its own. */
  furniture?: Item[];
}

export type ItemKind =
  | 'bed'
  | 'nightstand'
  | 'wardrobe'
  | 'loungeChair'
  | 'sideTable'
  | 'plant'
  | 'rug'
  | 'tv'
  | 'sofa'
  | 'armchair'
  | 'coffeeTable'
  | 'diningTable'
  | 'chair'
  | 'console'
  | 'counter'
  | 'hob'
  | 'sink'
  | 'fridge'
  | 'washer'
  | 'wc'
  | 'basin'
  | 'shower'
  | 'planter'
  | 'roundTable'
  // Fittings and finishes from the sample-flat brief: on the walls, from the ceiling, or built in.
  | 'ac'
  | 'art'
  | 'mirror'
  | 'mirrorTall'
  | 'mirrorArch'
  | 'mirrorOval'
  | 'shelf'
  | 'photos'
  | 'crockery'
  | 'shoeCabinet'
  | 'panel'
  | 'pendant'
  | 'dresser'
  | 'sconce'
  | 'stool'
  | 'bench'
  | 'desk'
  | 'windowSeat'
  | 'plantTall'
  | 'tallCabinet'
  | 'appliance'
  | 'uppers'
  | 'purifier'
  | 'rack'
  | 'garden'
  | 'lantern';

/** A piece of furniture: its footprint on the plan (feet) and the side its back is against. */
export interface Item {
  kind: ItemKind;
  x: number;
  y: number;
  /** Size along the plan's x and y, as drawn. */
  w: number;
  d: number;
  back: Side;
  /** Height of its bottom above the floor, and its own height (feet), when not the usual for its kind. */
  z?: number;
  h?: number;
}

/** Where things that hang or are wall-mounted usually sit: bottom above the floor, and height (feet). */
export const ITEM_LIFT: Partial<Record<ItemKind, [z: number, h: number]>> = {
  ac: [7.6, 1],
  art: [4.6, 2.6],
  mirror: [4, 2.2],
  mirrorTall: [3.3, 3.8],
  mirrorArch: [3.4, 3.4],
  mirrorOval: [0.2, 5.2],
  shelf: [4.6, 0.9],
  photos: [5.2, 1.6],
  pendant: [5.8, 1],
  dresser: [2.2, 0.9],
  sconce: [5, 0.8],
  uppers: [4.8, 2.6],
  purifier: [3.4, 1.3],
  rack: [8.2, 0.4],
  lantern: [7.1, 1.3],
  garden: [1.7, 5.4],
};

/** An item's bottom and height above the floor. */
export const liftOf = (it: Item): [number, number] => {
  const d = ITEM_LIFT[it.kind];
  return [it.z ?? d?.[0] ?? 0, it.h ?? d?.[1] ?? 0];
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A piece of the building's core: stairs, lifts, shafts, and the lift lobby. */
export interface CorePart {
  kind: 'stair' | 'lift' | 'shaft' | 'lobby';
  label: string;
  box: Box;
}

export interface PlateLayout {
  /** Width and depth of the slab's bounding box, in feet. */
  size: [number, number];
  /** The slab's outline, in feet, when it is not a plain rectangle. */
  outline?: Pt[];
  core: CorePart[];
  /** What lies beyond each side of the building. */
  edges: Record<Side, string>;
}

/** Where a home sits on its floor plate. */
export interface SlotPlacement {
  /** Top-left corner on the plate, in feet. */
  x: number;
  y: number;
  mirrorX?: boolean;
  mirrorY?: boolean;
}

// ---------------------------------------------------------------- geometry

export function bounds(pts: Pt[]): Box {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const rectOutline = (x: number, y: number, w: number, h: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** Area in sq ft (shoelace). */
export function area(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function contains(pts: Pt[], [x, y]: Pt): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToEdges(pts: Pt[], [x, y]: Pt): number {
  let d = Infinity;
  for (const [[x1, y1], [x2, y2]] of edgesOf(pts)) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - x1 - t * dx, y - y1 - t * dy));
  }
  return d;
}

/** A point well inside an outline (its centre for a rectangle; the roomiest spot for an L). */
export function innerPoint(pts: Pt[]): Pt {
  const b = bounds(pts);
  const c: Pt = [b.x + b.w / 2, b.y + b.h / 2];
  if (pts.length === 4 && contains(pts, c)) return c;
  let best = c;
  let bestD = -1;
  for (let i = 1; i < 24; i++)
    for (let j = 1; j < 24; j++) {
      const p: Pt = [b.x + (b.w * i) / 24, b.y + (b.h * j) / 24];
      if (!contains(pts, p)) continue;
      const d = distToEdges(pts, p);
      if (d > bestD + 0.01) {
        bestD = d;
        best = p;
      }
    }
  return best;
}

/** Whether an outline is a plain rectangle (extra corners along a side are allowed). */
export const isRect = (pts: Pt[]) => pts.length >= 4 && Math.abs(area(pts) - bounds(pts).w * bounds(pts).h) < 0.01;

/** Axis-aligned outlines cut into a grid of cells on their own corner lines; which cells are inside. */
function cells(polys: Pt[][]) {
  const xs = [...new Set(polys.flatMap((p) => p.map((q) => q[0])))].sort((a, b) => a - b);
  const ys = [...new Set(polys.flatMap((p) => p.map((q) => q[1])))].sort((a, b) => a - b);
  const fill = ys.slice(1).map((_, j) =>
    xs.slice(1).map((_, i) => {
      const c: Pt = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      return polys.some((p) => contains(p, c));
    }),
  );
  const on = (i: number, j: number) => j >= 0 && j < fill.length && i >= 0 && i < (fill[0]?.length ?? 0) && fill[j][i];
  return { xs, ys, on };
}

/** The largest rectangle inside an outline (the whole of it for a rectangle; the main body of an L). */
export function mainRect(pts: Pt[]): Box {
  if (isRect(pts)) return bounds(pts);
  const { xs, ys, on } = cells([pts]);
  let best: Box = bounds(pts);
  let bestA = -1;
  for (let i0 = 0; i0 < xs.length - 1; i0++)
    for (let i1 = i0; i1 < xs.length - 1; i1++)
      for (let j0 = 0; j0 < ys.length - 1; j0++)
        for (let j1 = j0; j1 < ys.length - 1; j1++) {
          const a = (xs[i1 + 1] - xs[i0]) * (ys[j1 + 1] - ys[j0]);
          if (a <= bestA) continue;
          let full = true;
          for (let i = i0; i <= i1 && full; i++) for (let j = j0; j <= j1 && full; j++) full = on(i, j);
          if (full) {
            bestA = a;
            best = { x: xs[i0], y: ys[j0], w: xs[i1 + 1] - xs[i0], h: ys[j1 + 1] - ys[j0] };
          }
        }
  return best;
}

/** An outline of square corners cut into boxes, a row at a time. */
export function boxesOf(pts: Pt[]): Box[] {
  const ys = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b);
  const xs = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b);
  const out: Box[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    let run: Box | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      if (!contains(pts, [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2])) run = null;
      else if (run) run.w = xs[i + 1] - run.x;
      else out.push((run = { x: xs[i], y: ys[j], w: xs[i + 1] - xs[i], h: ys[j + 1] - ys[j] }));
    }
  }
  return out;
}

/**
 * The outline of several axis-aligned outlines joined (a home from its rooms), as closed loops
 * running clockwise on the plan (y down). A home in one piece gives one loop.
 */
export function unionOutline(polys: Pt[][]): Pt[][] {
  const { xs, ys, on } = cells(polys);
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const from = new Map<string, Pt[][]>();
  const push = (a: Pt, b: Pt) => from.set(key(a), [...(from.get(key(a)) ?? []), [a, b]]);
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < xs.length - 1; i++) {
      if (!on(i, j)) continue;
      const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      if (!on(i, j - 1)) push([x0, y0], [x1, y0]);
      if (!on(i + 1, j)) push([x1, y0], [x1, y1]);
      if (!on(i, j + 1)) push([x1, y1], [x0, y1]);
      if (!on(i - 1, j)) push([x0, y1], [x0, y0]);
    }
  const loops: Pt[][] = [];
  for (;;) {
    const start = [...from.values()].find((l) => l.length)?.[0];
    if (!start) break;
    const loop: Pt[] = [];
    let e: Pt[] | undefined = start;
    while (e) {
      const list = from.get(key(e[0]))!;
      list.splice(list.indexOf(e), 1);
      loop.push(e[0]);
      e = from.get(key(e[1]))?.[0];
    }
    // Drop corners in the middle of a straight run.
    const out = loop.filter((p, k) => {
      const a = loop[(k + loop.length - 1) % loop.length];
      const b = loop[(k + 1) % loop.length];
      return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    });
    if (out.length >= 4) loops.push(out);
  }
  return loops.sort((a, b) => area(b) - area(a));
}

/** The edges of an outline, as [a, b] pairs. */
export const edgesOf = (pts: Pt[]): [Pt, Pt][] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);

/** 15.25 → 15′ 3″ */
export function feetInches(ft: number): string {
  let f = Math.floor(ft);
  let i = Math.round((ft - f) * 12);
  if (i === 12) {
    f += 1;
    i = 0;
  }
  return i ? `${f}′ ${i}″` : `${f}′`;
}

/** A room's width and depth in feet: as entered in the admin panel, or else its outline's. */
export function roomFeet(room: LayoutRoom): [number, number] {
  const b = bounds(room.outline);
  return room.size ?? [b.w, b.h];
}

/** A room's floor in square feet: that of its outline, grown or shrunk with the size entered for it. */
export function roomArea(room: LayoutRoom): number {
  if (!room.size) return area(room.outline);
  const b = bounds(room.outline);
  return (area(room.outline) * room.size[0] * room.size[1]) / (b.w * b.h);
}

/** "15′ 3″ × 16′ 11″" for a room. */
export function roomSize(room: LayoutRoom): string {
  const [w, d] = roomFeet(room);
  return `${feetInches(w)} × ${feetInches(d)}`;
}

// ---------------------------------------------------------------- placing

/** Mirror a layout inside its own outline (for homes mirrored on the floor plate). */
export function mirrorLayout(l: UnitLayout, mx: boolean, my: boolean): UnitLayout {
  if (!mx && !my) return l;
  const [W, H] = l.size;
  const p = ([x, y]: Pt): Pt => [mx ? W - x : x, my ? H - y : y];
  const room = (r: LayoutRoom): LayoutRoom => ({ ...r, outline: r.outline.map(p) });
  const box = (b: Box): Box => ({ ...b, x: mx ? W - b.x - b.w : b.x, y: my ? H - b.y - b.h : b.y });
  const flip: Record<Side, Side> = { top: my ? 'bottom' : 'top', bottom: my ? 'top' : 'bottom', left: mx ? 'right' : 'left', right: mx ? 'left' : 'right' };
  return {
    ...l,
    rooms: l.rooms.map(room),
    outdoor: l.outdoor.map(room),
    openings: l.openings.map((o) => ({ ...o, a: p(o.a), b: p(o.b) })),
    solids: l.solids?.map(box),
    shafts: l.shafts?.map(box),
    furniture: l.furniture?.map((f) => {
      const b = box({ x: f.x, y: f.y, w: f.w, h: f.d });
      return { ...f, x: b.x, y: b.y, back: flip[f.back] };
    }),
  };
}

/**
 * Which side of the home a room edge faces out on, if it is an outside wall: on the home's
 * bounding box, or on a step in its outline (a room on one side of the edge, none on the other).
 */
export function outlineSide(l: UnitLayout, a: Pt, b: Pt, eps = 0.05): Side | null {
  const [W, H] = l.size;
  const horiz = Math.abs(a[1] - b[1]) < eps;
  const vert = Math.abs(a[0] - b[0]) < eps;
  if (horiz) {
    if (Math.abs(a[1]) < eps) return 'top';
    if (Math.abs(a[1] - H) < eps) return 'bottom';
  }
  if (vert) {
    if (Math.abs(a[0]) < eps) return 'left';
    if (Math.abs(a[0] - W) < eps) return 'right';
  }
  if ((!horiz && !vert) || !l.rooms.length) return null;
  // Just off the middle (off any corner line), a step either side of the edge.
  const t = 0.513;
  const m: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const inside = (p: Pt) => l.rooms.some((r) => contains(r.outline, p));
  const d = 0.3;
  if (horiz) {
    const up = inside([m[0], m[1] - d]);
    const down = inside([m[0], m[1] + d]);
    return up === down ? null : up ? 'bottom' : 'top';
  }
  const left = inside([m[0] - d, m[1]]);
  const right = inside([m[0] + d, m[1]]);
  return left === right ? null : left ? 'right' : 'left';
}

/** Sides of a room's box that have windows or balcony doors (its outside walls). */
export function windowSides(l: UnitLayout, room: LayoutRoom): Side[] {
  const b = bounds(room.outline);
  const out = new Set<Side>();
  for (const o of l.openings) {
    if (o.kind !== 'window' && o.kind !== 'slider') continue;
    const mx = (o.a[0] + o.b[0]) / 2;
    const my = (o.a[1] + o.b[1]) / 2;
    const near = (v: number, t: number) => Math.abs(v - t) < 0.6;
    const inX = mx > b.x - 0.1 && mx < b.x + b.w + 0.1;
    const inY = my > b.y - 0.1 && my < b.y + b.h + 0.1;
    if (inX && near(my, b.y)) out.add('top');
    else if (inX && near(my, b.y + b.h)) out.add('bottom');
    else if (inY && near(mx, b.x)) out.add('left');
    else if (inY && near(mx, b.x + b.w)) out.add('right');
  }
  return [...out];
}

// ---------------------------------------------------------------- drafting help

interface Shared {
  a: Pt;
  b: Pt;
}

/** The stretch of wall two rooms share, if they touch along an edge. */
function sharedWall(r1: LayoutRoom, r2: LayoutRoom): Shared | null {
  let best: Shared | null = null;
  let bestLen = 0;
  for (const [a1, b1] of edgesOf(r1.outline)) {
    for (const [a2, b2] of edgesOf(r2.outline)) {
      const horiz = Math.abs(a1[1] - b1[1]) < 0.01 && Math.abs(a2[1] - b2[1]) < 0.01 && Math.abs(a1[1] - a2[1]) < 0.01;
      const vert = Math.abs(a1[0] - b1[0]) < 0.01 && Math.abs(a2[0] - b2[0]) < 0.01 && Math.abs(a1[0] - a2[0]) < 0.01;
      if (!horiz && !vert) continue;
      const k = horiz ? 0 : 1;
      const lo = Math.max(Math.min(a1[k], b1[k]), Math.min(a2[k], b2[k]));
      const hi = Math.min(Math.max(a1[k], b1[k]), Math.max(a2[k], b2[k]));
      if (hi - lo > bestLen) {
        bestLen = hi - lo;
        best = horiz ? { a: [lo, a1[1]], b: [hi, a1[1]] } : { a: [a1[0], lo], b: [a1[0], hi] };
      }
    }
  }
  return bestLen > 2.5 ? best : null;
}

/**
 * Drafts the doors and windows for a layout traced without them: a door from
 * each room to the hall it opens off, windows on the outside walls, and glass
 * doors onto the balconies. The front door is given. The editor shows the
 * result for the person tracing to move or fix.
 */
export function draftOpenings(
  rooms: LayoutRoom[],
  outdoor: LayoutRoom[],
  size: [number, number],
  outside: Side[],
  entry: Opening,
  /** Doors the drawing shows explicitly: [room, room it opens into]. */
  links: [string, string][] = [],
): Opening[] {
  const out: Opening[] = [entry];
  const byName = (n: string) => rooms.find((r) => r.name === n);
  const l: UnitLayout = { size, rooms, outdoor, openings: [], walls: { outer: 0, inner: 0, height: 0 } };
  const hubs = rooms.filter((r) => r.kind === 'foyer' || r.kind === 'living');
  const exterior = (p: Pt) => {
    const [W, H] = size;
    const d: number[] = [];
    if (outside.includes('top')) d.push(p[1]);
    if (outside.includes('bottom')) d.push(H - p[1]);
    if (outside.includes('left')) d.push(p[0]);
    if (outside.includes('right')) d.push(W - p[0]);
    return Math.min(...d, 1e9);
  };
  /** A door on a shared wall, at the end away from the windows (furniture stands by the walls in between). */
  const door = (s: Shared, width: number, kind: Opening['kind'] = 'door'): Opening => {
    const horiz = Math.abs(s.a[1] - s.b[1]) < 0.01;
    const k = horiz ? 0 : 1;
    const lo = Math.min(s.a[k], s.b[k]);
    const hi = Math.max(s.a[k], s.b[k]);
    const len = hi - lo;
    const w = Math.min(width, len - 1);
    const at = (v: number): Pt => (horiz ? [v, s.a[1]] : [s.a[0], v]);
    if (kind === 'open' || len < w + 3) {
      const m = (lo + hi) / 2;
      return { kind, a: at(m - w / 2), b: at(m + w / 2) };
    }
    const nearLo = at(lo + 0.6);
    const nearHi = at(hi - 0.6);
    const useHi = exterior(nearHi) >= exterior(nearLo);
    return useHi ? { kind, a: at(hi - 0.6 - w), b: at(hi - 0.6) } : { kind, a: at(lo + 0.6), b: at(lo + 0.6 + w) };
  };

  // Living and foyer open into each other.
  for (let i = 0; i < hubs.length; i++)
    for (let j = i + 1; j < hubs.length; j++) {
      const s = sharedWall(hubs[i], hubs[j]);
      if (s) out.push(door(s, 6, 'open'));
    }

  const linked = new Set(links.map(([a]) => a));
  for (const [a, b] of links) {
    const ra = byName(a);
    const rb = byName(b);
    const s = ra && rb && sharedWall(ra, rb);
    if (s) out.push(door(s, ra.kind === 'bath' ? 2.5 : 3));
  }

  for (const r of rooms) {
    if (r.kind === 'foyer' || r.kind === 'living' || linked.has(r.name)) continue;
    const touching = (pool: LayoutRoom[]) => pool.map((h) => ({ h, s: sharedWall(r, h) })).filter((x): x is { h: LayoutRoom; s: Shared } => !!x.s);
    let pick: Shared | null = null;
    if (r.kind === 'bath') {
      // En-suite first, else off the hall, else any room.
      pick =
        touching(rooms.filter((x) => x.kind === 'bedroom')).sort((p, q) => q.s.b[0] - q.s.a[0] + q.s.b[1] - q.s.a[1] - (p.s.b[0] - p.s.a[0] + p.s.b[1] - p.s.a[1]))[0]?.s ??
        touching(hubs)[0]?.s ??
        touching(rooms.filter((x) => x !== r && x.kind !== 'bath'))[0]?.s ??
        null;
    } else {
      const fromHub = touching(hubs).sort((p, q) => (p.h.kind === 'foyer' ? -1 : 1) - (q.h.kind === 'foyer' ? -1 : 1));
      pick = fromHub[0]?.s ?? touching(rooms.filter((x) => x !== r && x.kind !== 'bath'))[0]?.s ?? null;
    }
    if (pick) out.push(door(pick, r.kind === 'bath' ? 2.5 : r.kind === 'kitchen' ? 4 : 3, r.kind === 'kitchen' ? 'open' : 'door'));
  }

  // Glass doors onto balconies, from the room behind.
  const glazed = new Set<string>();
  for (const o of outdoor) {
    const behind = rooms
      .filter((r) => r.kind !== 'bath')
      .map((r) => ({ r, s: sharedWall(o, r) }))
      .filter((x) => x.s).sort((p, q) => (q.r.kind === 'living' ? 1 : 0) - (p.r.kind === 'living' ? 1 : 0))[0];
    if (!behind?.s) continue;
    const s = behind.s;
    const horiz = Math.abs(s.a[1] - s.b[1]) < 0.01;
    const k = horiz ? 0 : 1;
    const lo = Math.min(s.a[k], s.b[k]);
    const hi = Math.max(s.a[k], s.b[k]);
    const w = Math.min(8, (hi - lo) * 0.7);
    const m = (lo + hi) / 2;
    const at = (v: number): Pt => (horiz ? [v, s.a[1]] : [s.a[0], v]);
    out.push({ kind: 'slider', a: at(m - w / 2), b: at(m + w / 2) });
    glazed.add(`${rooms.indexOf(behind.r)}:${horiz ? 'h' : 'v'}${horiz ? s.a[1] : s.a[0]}`);
  }

  // Windows on every outside wall without a glass door.
  rooms.forEach((r, ri) => {
    for (const [a, b] of edgesOf(r.outline)) {
      const side = outlineSide(l, a, b);
      if (!side || !outside.includes(side)) continue;
      const horiz = side === 'top' || side === 'bottom';
      const em: Pt = [(entry.a[0] + entry.b[0]) / 2, (entry.a[1] + entry.b[1]) / 2];
      const onEdge = horiz
        ? Math.abs(em[1] - a[1]) < 0.05 && em[0] > Math.min(a[0], b[0]) && em[0] < Math.max(a[0], b[0])
        : Math.abs(em[0] - a[0]) < 0.05 && em[1] > Math.min(a[1], b[1]) && em[1] < Math.max(a[1], b[1]);
      if (onEdge) continue;
      if (glazed.has(`${ri}:${horiz ? 'h' : 'v'}${horiz ? a[1] : a[0]}`)) continue;
      const k = horiz ? 0 : 1;
      const lo = Math.min(a[k], b[k]);
      const hi = Math.max(a[k], b[k]);
      const w = Math.min((hi - lo) * 0.55, 12.5);
      if (w < 2) continue;
      const m = (lo + hi) / 2;
      const at = (v: number): Pt => (horiz ? [v, a[1]] : [a[0], v]);
      out.push({ kind: 'window', a: at(m - w / 2), b: at(m + w / 2) });
    }
  });
  return out;
}
