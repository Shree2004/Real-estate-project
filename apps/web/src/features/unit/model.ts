import { bounds, mainRect, outlineSide, windowSides, type Box, type Item, type LayoutRoom, type Opening, type Pt, type Side, type UnitLayout } from '@re/shared';

/**
 * The home as 3D pieces, worked out from its traced layout (feet): walls with
 * their door and window openings cut out, floors, and furniture for each room.
 * Plain data — the scene turns it into meshes. Feet throughout; x east,
 * z south (down the plan), y up; the home's centre is the origin.
 */

/** Walls are cut away at this height (like a dollhouse) so you can see into every room. */
export const WALL_H = 5.5;
const DOOR_H = 7;
const SILL = 2.5;
const HEAD = 7;

export type Finish = 'wall' | 'lintel' | 'glass' | 'door' | 'entry';

export interface WallPiece {
  /** Centre of the piece on the plan. */
  x: number;
  z: number;
  len: number;
  thick: number;
  y0: number;
  y1: number;
  /** Turn about the vertical axis, radians. */
  rot: number;
  finish: Finish;
}

export interface Piece {
  shape: 'box' | 'cyl' | 'ball';
  x: number;
  z: number;
  /** Bottom of the piece. */
  y: number;
  w: number;
  d: number;
  h: number;
  color: string;
  /** Glows softly (lamps). */
  glow?: boolean;
}

export interface Furnished {
  /** Room centre and turn; pieces are in the room's own frame. */
  x: number;
  z: number;
  rot: number;
  pieces: Piece[];
}

export const MAT = {
  linen: '#f6f1e8',
  pillow: '#fffdf8',
  fabric: '#e2d7c6',
  fabricDark: '#c9baa2',
  wood: '#6e5340',
  woodLight: '#a8865f',
  stone: '#ebe5da',
  ceramic: '#fbfaf7',
  metal: '#b9bfc4',
  water: '#cfe3ec',
  sage: '#7f9688',
  cognac: '#b5845a',
  rug: '#b8a58c',
  rugSage: '#9fae98',
  leaf: '#5f8a4c',
  leafLight: '#7ea563',
  pot: '#8c7a66',
  dark: '#2f2c2a',
  shade: '#fff1d6',
  oak: '#cdb594',
};

// ---------------------------------------------------------------- walls

interface Run {
  /** Along x (h) or along z (v). */
  dir: 'h' | 'v';
  /** The fixed coordinate. */
  at: number;
  lo: number;
  hi: number;
  thick: number;
}

const near = (a: number, b: number, e = 0.06) => Math.abs(a - b) < e;

/** Every wall line in the home, with shared walls counted once. */
function wallRuns(l: UnitLayout): Run[] {
  const raw: Run[] = [];
  for (const r of l.rooms)
    r.outline.forEach((a, i) => {
      const b = r.outline[(i + 1) % r.outline.length];
      const thick = outlineSide(l, a, b) ? l.walls.outer : l.walls.inner;
      if (near(a[1], b[1])) raw.push({ dir: 'h', at: a[1], lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]), thick });
      else if (near(a[0], b[0])) raw.push({ dir: 'v', at: a[0], lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]), thick });
      // Slanted walls are rare in plans; they would be added here as single runs.
    });
  // Merge overlapping runs on the same line.
  const groups = new Map<string, Run[]>();
  for (const r of raw) {
    const k = `${r.dir}${r.at.toFixed(2)}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: Run[] = [];
  for (const g of groups.values()) {
    g.sort((p, q) => p.lo - q.lo);
    let cur = { ...g[0] };
    for (const r of g.slice(1)) {
      if (r.lo <= cur.hi + 0.01 && r.thick === cur.thick) cur.hi = Math.max(cur.hi, r.hi);
      else if (r.lo <= cur.hi + 0.01) {
        // Different thickness meeting on one line: keep the thicker over the overlap.
        if (r.thick > cur.thick) {
          if (r.lo > cur.lo) out.push({ ...cur, hi: r.lo });
          cur = { ...r, hi: Math.max(r.hi, cur.hi) };
        } else cur.hi = Math.max(cur.hi, r.hi);
      } else {
        out.push(cur);
        cur = { ...r };
      }
    }
    out.push(cur);
  }
  return out;
}

export function buildWalls(l: UnitLayout): WallPiece[] {
  const [W, H] = l.size;
  const pieces: WallPiece[] = [];
  const add = (run: Run, lo: number, hi: number, y0: number, y1: number, finish: Finish, thick = run.thick) => {
    if (hi - lo < 0.02 || y1 - y0 < 0.02) return;
    const m = (lo + hi) / 2;
    pieces.push({
      x: (run.dir === 'h' ? m : run.at) - W / 2,
      z: (run.dir === 'h' ? run.at : m) - H / 2,
      len: hi - lo,
      thick,
      y0,
      y1,
      rot: run.dir === 'h' ? 0 : Math.PI / 2,
      finish,
    });
  };
  for (const run of wallRuns(l)) {
    const holes = l.openings
      .filter((o) => (run.dir === 'h' ? near(o.a[1], run.at) && near(o.b[1], run.at) : near(o.a[0], run.at) && near(o.b[0], run.at)))
      .map((o) => {
        const k = run.dir === 'h' ? 0 : 1;
        return { o, lo: Math.max(run.lo, Math.min(o.a[k], o.b[k])), hi: Math.min(run.hi, Math.max(o.a[k], o.b[k])) };
      })
      .filter((h) => h.hi > h.lo)
      .sort((p, q) => p.lo - q.lo);
    // Extend each run by half the crossing wall so corners close.
    let at = run.lo - run.thick / 2;
    const end = run.hi + run.thick / 2;
    for (const { o, lo, hi } of holes) {
      add(run, at, lo, 0, WALL_H, 'wall');
      fill(run, o, lo, hi);
      at = hi;
    }
    add(run, at, end, 0, WALL_H, 'wall');
  }
  function fill(run: Run, o: Opening, lo: number, hi: number) {
    const top = (y: number) => Math.min(y, WALL_H);
    switch (o.kind) {
      case 'entry':
        add(run, lo, hi, top(DOOR_H), WALL_H, 'lintel');
        // The leaf itself is drawn on its own, so it can swing open.
        break;
      case 'door':
        add(run, lo, hi, top(DOOR_H), WALL_H, 'lintel');
        break;
      case 'open':
        break;
      case 'window':
        add(run, lo, hi, 0, SILL, 'wall');
        add(run, lo, hi, top(HEAD), WALL_H, 'lintel');
        add(run, lo, hi, SILL, top(HEAD), 'glass', 0.12);
        break;
      case 'slider':
        add(run, lo, hi, top(HEAD + 0.5), WALL_H, 'lintel');
        add(run, lo, hi, 0, top(HEAD + 0.5), 'glass', 0.12);
        break;
    }
  }
  return pieces;
}

/** Glass railings on balcony edges that face out. */
export function buildRailings(l: UnitLayout): WallPiece[] {
  const [W, H] = l.size;
  const out: WallPiece[] = [];
  for (const r of l.outdoor) {
    r.outline.forEach((a, i) => {
      const b = r.outline[(i + 1) % r.outline.length];
      const onSlab = (near(a[1], b[1]) && (near(a[1], 0) || near(a[1], H))) || (near(a[0], b[0]) && (near(a[0], 0) || near(a[0], W)));
      if (onSlab) return;
      const h = near(a[1], b[1]);
      out.push({
        x: (a[0] + b[0]) / 2 - W / 2,
        z: (a[1] + b[1]) / 2 - H / 2,
        len: h ? Math.abs(b[0] - a[0]) : Math.abs(b[1] - a[1]),
        thick: 0.1,
        y0: 0,
        y1: 3.5,
        rot: h ? 0 : Math.PI / 2,
        finish: 'glass',
      });
    });
  }
  return out;
}

// ---------------------------------------------------------------- furniture

const box = (x: number, z: number, w: number, d: number, h: number, color: string, y = 0): Piece => ({ shape: 'box', x, z, y, w, d, h, color });
const cyl = (x: number, z: number, r: number, h: number, color: string, y = 0, glow = false): Piece => ({ shape: 'cyl', x, z, y, w: r * 2, d: r * 2, h, color, glow });
const ball = (x: number, z: number, r: number, color: string, y: number): Piece => ({ shape: 'ball', x, z, y, w: r * 2, d: r * 2, h: r * 2, color });

const plant = (x: number, z: number, s = 1): Piece[] => [
  cyl(x, z, 0.42 * s, 1.1 * s, MAT.pot),
  ball(x - 0.2 * s, z - 0.1 * s, 0.62 * s, MAT.leaf, 1.0 * s),
  ball(x + 0.25 * s, z + 0.15 * s, 0.55 * s, MAT.leafLight, 1.35 * s),
  ball(x, z, 0.5 * s, MAT.leaf, 1.85 * s),
];

/** Sofa facing −z (towards the back wall). */
function sofa(x: number, z: number, w: number): Piece[] {
  const d = 2.9;
  const n = w > 6.75 ? 3 : 2;
  const cw = (w - 1.4) / n;
  return [
    box(x, z, w, d, 1.35, MAT.fabricDark),
    box(x, z + d / 2 - 0.4, w, 0.8, 2.75, MAT.fabric),
    box(x - w / 2 + 0.35, z, 0.7, d, 2.0, MAT.fabric),
    box(x + w / 2 - 0.35, z, 0.7, d, 2.0, MAT.fabric),
    ...Array.from({ length: n }, (_, i) => box(x - w / 2 + 0.7 + cw * (i + 0.5), z - 0.25, cw - 0.12, d - 1.0, 0.35, MAT.fabric, 1.35)),
  ];
}

function dining(cx: number, cz: number, long: number, alongZ: boolean): Piece[] {
  const tl = Math.max(4, Math.min(long, 6.25));
  const tw = 2.9;
  const w = alongZ ? tw : tl;
  const d = alongZ ? tl : tw;
  const per = tl > 5 ? 3 : 2;
  const out: Piece[] = [box(cx, cz, w, d, 0.18, MAT.wood, 2.35), box(cx, cz, w * 0.3, d * 0.6, 2.35, MAT.wood)];
  for (let i = 0; i < per; i++) {
    const t = ((i + 0.5) / per - 0.5) * tl;
    for (const s of [-1, 1]) {
      const px = alongZ ? cx + s * (w / 2 + 0.9) : cx + t;
      const pz = alongZ ? cz + t : cz + s * (d / 2 + 0.9);
      out.push(box(px, pz, 1.4, 1.4, 1.55, MAT.stone));
      out.push(alongZ ? box(px + s * 0.6, pz, 0.22, 1.4, 1.5, MAT.stone, 1.55) : box(px, pz + s * 0.6, 1.4, 0.22, 1.5, MAT.stone, 1.55));
    }
  }
  out.push(ball(cx, cz, 0.35, MAT.leafLight, 2.5));
  return out;
}

function bedroom(W: number, H: number, master: boolean): Piece[] {
  const bw = Math.min(master ? 6.6 : 5.6, W - 4.5);
  const bl = Math.min(master ? 7.6 : 7, H * 0.62);
  const top = -H / 2 + 0.3;
  const bz = top + 0.4 + bl / 2;
  const ns = W > bw + 4.6;
  const robe = W >= bw + 5.4 && H > bl + 3;
  const out: Piece[] = [
    box(0, top + 0.4 + bl * 0.55, bw + 3.6, bl * 0.9, 0.04, master ? MAT.rugSage : MAT.rug),
    box(0, top + 0.2, bw + 0.6, 0.45, 3.6, MAT.woodLight),
    box(0, bz, bw, bl, 1.1, MAT.woodLight),
    box(0, bz, bw - 0.12, bl - 0.2, 0.65, MAT.linen, 1.1),
    box(0, top + 0.4 + bl * 0.62, bw + 0.04, bl * 0.66, 0.16, MAT.fabric, 1.72),
    box(0, top + 0.4 + bl * 0.82, bw + 0.08, bl * 0.14, 0.2, master ? MAT.sage : MAT.cognac, 1.75),
    box(-bw / 4, top + 1.25, bw / 2 - 0.5, 1.25, 0.42, MAT.pillow, 1.75),
    box(bw / 4, top + 1.25, bw / 2 - 0.5, 1.25, 0.42, MAT.pillow, 1.75),
  ];
  if (ns)
    for (const s of [-1, 1]) {
      out.push(box(s * (bw / 2 + 1.05), top + 0.85, 1.4, 1.4, 1.9, MAT.woodLight));
      out.push(cyl(s * (bw / 2 + 1.05), top + 0.85, 0.42, 0.8, MAT.shade, 1.9, true));
    }
  // Wardrobe along a side wall, clear of the windows.
  const lw = Math.min(H * 0.45, 8);
  if (robe) {
    out.push(box(-W / 2 + 0.3 + 1.0, H / 2 - 0.3 - lw / 2, 2.0, lw, 7.2, MAT.oak));
    for (let i = 1; i < Math.round(lw / 2); i++) out.push(box(-W / 2 + 2.32, H / 2 - 0.3 - lw + (lw * i) / Math.round(lw / 2), 0.04, 0.05, 4.6, MAT.wood, 0.4));
  }
  if (!ns && W > 7.5 && H > 10) out.push(...plant(W / 2 - 1.3, -H / 2 + 1.4, 0.8));
  if (W > 16 && H > 13.5) {
    out.push(box(W / 2 - 2.9, H / 2 - 3.2, 2.6, 2.6, 1.4, MAT.fabricDark), box(W / 2 - 2.9, H / 2 - 2.2, 2.6, 0.6, 2.7, MAT.fabric));
    if (!robe) out.push(...plant(-W / 2 + 1.5, H / 2 - 1.5, 1));
  }
  return out;
}

/** A dining room of its own: the table in the middle, a sideboard on the back wall. */
function diningRoom(W: number, H: number): Piece[] {
  return [
    box(0, 0, Math.min(W, 9) - 2, Math.min(H, 8) - 2.6, 0.04, MAT.rug),
    ...dining(0, 0.4, (W >= H ? W : H) - 5, W < H),
    box(0, -H / 2 + 0.75, Math.min(6, W - 3), 1.3, 2.7, MAT.wood),
    ...plant(W / 2 - 1.4, -H / 2 + 1.4, 0.95),
  ];
}

/** A living room with the dining room next door: sofa, coffee table and TV wall only. */
function lounge(W: number, H: number): Piece[] {
  const sw = Math.min(8.2, W - 3.8);
  return [
    box(0, 0.4, Math.min(W - 3, 10), Math.min(H - 3.4, 7), 0.04, MAT.rug),
    box(0, -H / 2 + 0.9, 6.4, 1.2, 1.6, MAT.wood),
    box(0, -H / 2 + 0.45, 4.6, 0.14, 2.6, MAT.dark, 2.4),
    box(0, 0.2, 3.8, 1.9, 1.2, MAT.woodLight),
    ...sofa(0, H / 2 - 2.2, sw),
    ...plant(W / 2 - 1.5, H / 2 - 1.5, 1.05),
    ...plant(-W / 2 + 1.5, -H / 2 + 1.5, 0.9),
  ];
}

function living(W: number, H: number): Piece[] {
  if (W >= H) {
    const lx = -W / 4;
    const sw = Math.min(8.2, W / 2 - 3.2);
    return [
      box(lx, 0.6, W / 2 - 3, H - 5.6, 0.04, MAT.rug),
      box(lx, -H / 2 + 0.9, 6.4, 1.2, 1.6, MAT.wood),
      box(lx, -H / 2 + 0.45, 4.6, 0.14, 2.6, MAT.dark, 2.4),
      box(lx, 0.2, 3.8, 1.9, 1.2, MAT.woodLight),
      ...sofa(lx, H / 2 - 3.4, sw),
      ...dining(W / 4, 0.25, H - 7.5, true),
      ...plant(W / 2 - 1.5, -H / 2 + 1.5, 1.05),
      ...plant(-W / 2 + 1.5, H / 2 - 1.5, 0.9),
    ];
  }
  const ly = -H / 4;
  return [
    box(0, ly + 0.4, W - 3.5, H / 2 - 3.8, 0.04, MAT.rug),
    box(0, -H / 2 + 0.9, 6.4, 1.2, 1.6, MAT.wood),
    box(0, -H / 2 + 0.45, 4.6, 0.14, 2.6, MAT.dark, 2.4),
    box(0, ly + 0.2, 3.8, 1.8, 1.2, MAT.woodLight),
    ...sofa(0, ly + 2.6, Math.min(8.2, W - 3.8)),
    ...dining(0, H / 4 + 0.8, W - 6.2, false),
    ...plant(W / 2 - 1.5, H / 2 - 1.5, 1.05),
  ];
}

function kitchen(W: number, H: number): Piece[] {
  const d = 1.9;
  const out: Piece[] = [box(0, -H / 2 + 0.3 + d / 2, W - 0.6, d, 3, MAT.stone)];
  out.push(box(W / 2 - 3.3, -H / 2 + 1.2, 2.6, 1.4, 0.05, MAT.dark, 3));
  if (H > 5.75) {
    out.push(box(-W / 2 + 0.3 + d / 2, d / 2, d, H - 0.6 - d, 3, MAT.stone));
    out.push(box(-W / 2 + 1.3, 0.2, 1.4, 2.0, 0.08, MAT.metal, 2.95));
  }
  out.push(box(-W / 2 + 1.45, H / 2 - 1.45, 2.3, 2.3, 6.3, MAT.metal));
  if (W > 10 && H > 10) {
    out.push(box(1.75, 1.6, 5, 2.3, 3, MAT.stone));
    for (const i of [-1, 0, 1]) out.push(cyl(1.75 + i * 1.5, 3.4, 0.5, 2.3, MAT.woodLight));
  }
  return out;
}

function bath(W: number, H: number): Piece[] {
  const out: Piece[] = [
    box(-W / 2 + 1.5, -H / 2 + 0.6, 1.8, 0.75, 2.6, MAT.ceramic),
    cyl(-W / 2 + 1.5, -H / 2 + 1.75, 0.72, 1.3, MAT.ceramic),
    box(W / 2 - 1.95, -H / 2 + 1.15, 3.3, 1.7, 2.8, MAT.stone),
    cyl(W / 2 - 1.95, -H / 2 + 1.15, 0.55, 0.15, MAT.ceramic, 2.8),
    box(W / 2 - 1.95, -H / 2 + 0.33, 2.6, 0.06, 2.4, '#d8e2e6', 3.4),
  ];
  if (H > 6.9 && W > 6.75) {
    const L = Math.min(W - 0.8, 7.2);
    out.push(box(-W / 2 + 0.4 + L / 2, H / 2 - 1.75, L, 2.8, 1.8, MAT.ceramic));
    out.push(box(-W / 2 + 0.4 + L / 2, H / 2 - 1.75, L - 0.8, 2.0, 0.06, MAT.water, 1.75));
  } else {
    out.push(box(W / 2 - 1.75, H / 2 - 1.75, 2.8, 2.8, 0.12, MAT.water));
    out.push({ shape: 'box', x: W / 2 - 3.15, z: H / 2 - 1.75, y: 0, w: 0.06, d: 2.8, h: 6.5, color: 'glass' });
  }
  return out;
}

function study(W: number, H: number): Piece[] {
  const out = [box(0, -H / 2 + 1.1, Math.min(W * 0.62, 5), 1.6, 2.5, MAT.woodLight), cyl(0, -H / 2 + 2.9, 0.8, 1.5, MAT.fabricDark)];
  if (W > 7.5) out.push(box(W / 2 - 0.85, 0, 1.1, H - 1.2, 6.5, MAT.wood));
  out.push(box(0, -H / 2 + 0.6, 1.8, 0.4, 1.2, MAT.dark, 2.5));
  return out;
}

function foyer(W: number, H: number): Piece[] {
  return [box(-W / 2 + 0.4 + Math.min(3.8, W - 3.8) / 2, -H / 2 + 0.85, Math.min(3.8, W - 3.8), 1, 2.8, MAT.woodLight), ...plant(W / 2 - 1.2, -H / 2 + 1.2, 0.9)];
}

function outdoor(W: number, H: number): Piece[] {
  const out: Piece[] = [];
  for (const s of [-1, 1]) {
    out.push(box(s * (W / 2 - 0.85), 0, 1.1, H - 0.7, 1.5, MAT.pot));
    for (let z = -H / 2 + 1; z < H / 2 - 0.5; z += 1.6) out.push(ball(s * (W / 2 - 0.85), z, 0.6, (z * 7) % 2 > 1 ? MAT.leaf : MAT.leafLight, 1.3));
  }
  out.push(box(-1.4, 0.2, 1.5, 1.5, 1.4, MAT.linen), box(1.4, 0.2, 1.5, 1.5, 1.4, MAT.linen), cyl(0, 0.2, 0.6, 1.6, MAT.woodLight));
  if (H > 5)
    for (const s of [-1, 1]) out.push(box(s * (W / 4), -H / 2 + 2.6, 2.1, 4.2, 1.1, MAT.linen));
  return out;
}

const ANGLE: Record<Side, number> = { top: 0, right: 90, bottom: 180, left: 270 };
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Furniture for one room, laid out against its back wall (the one facing away from the windows). */
export function furnish(room: LayoutRoom, l: UnitLayout, plain: boolean): Furnished | null {
  // An L-shaped room is furnished in its main body.
  const b = plain ? bounds(room.outline) : mainRect(room.outline);
  const [W0, H0] = l.size;
  let back: Side = 'top';
  if (room.kind === 'outdoor') back = b.x + b.w <= 0.05 ? 'right' : b.x >= W0 - 0.05 ? 'left' : b.y + b.h <= 0.05 ? 'bottom' : 'top';
  else {
    const f = windowSides(l, room);
    if (room.kind === 'study') back = f[0] ?? 'top';
    else if (f.length) back = OPPOSITE[f[0]];
    else back = b.w >= b.h ? 'top' : 'left';
  }
  const a = ANGLE[back];
  const turned = a === 90 || a === 270;
  const W = turned ? b.h : b.w;
  const H = turned ? b.w : b.h;
  const pieces =
    room.kind === 'outdoor'
      ? outdoor(W, H)
      : room.kind === 'foyer'
        ? foyer(W, H)
        : room.kind === 'bath'
          ? bath(W, H)
          : room.kind === 'kitchen'
            ? kitchen(W, H)
            : room.kind === 'study'
              ? study(W, H)
              : room.kind === 'living'
                ? /dining/i.test(room.name) && !/living/i.test(room.name)
                  ? diningRoom(W, H)
                  : l.rooms.some((r) => r !== room && /dining/i.test(r.name))
                    ? lounge(W, H)
                    : living(W, H)
                : bedroom(W, H, /Master/.test(room.name));
  return { x: b.x + b.w / 2 - W0 / 2, z: b.y + b.h / 2 - H0 / 2, rot: (-a * Math.PI) / 180, pieces };
}

/** Plan point (feet, from the home's top-left) for a point in the scene. */
export const toPlan = (l: UnitLayout, x: number, z: number): Pt => [x + l.size[0] / 2, z + l.size[1] / 2];

// ---------------------------------------------------------------- the drawing's own furniture

/** The thick grey walls and columns of the plan, as full-height blocks. */
export function buildSolids(l: UnitLayout): WallPiece[] {
  const [W, H] = l.size;
  return (l.solids ?? []).map((b) => ({ x: b.x + b.w / 2 - W / 2, z: b.y + b.h / 2 - H / 2, len: b.w, thick: b.h, y0: 0, y1: WALL_H + 0.02, rot: 0, finish: 'wall' as const }));
}

/** Low walls round each duct (where a room's wall is already, they sit inside it). */
export function buildShaftWalls(l: UnitLayout): WallPiece[] {
  const [W, H] = l.size;
  const out: WallPiece[] = [];
  for (const b of l.shafts ?? []) {
    const t = 0.3;
    const y1 = WALL_H - 0.03;
    out.push(
      { x: b.x + b.w / 2 - W / 2, z: b.y - H / 2, len: b.w, thick: t, y0: 0, y1, rot: 0, finish: 'wall' },
      { x: b.x + b.w / 2 - W / 2, z: b.y + b.h - H / 2, len: b.w, thick: t, y0: 0, y1, rot: 0, finish: 'wall' },
      { x: b.x - W / 2, z: b.y + b.h / 2 - H / 2, len: b.h, thick: t, y0: 0, y1, rot: Math.PI / 2, finish: 'wall' },
      { x: b.x + b.w - W / 2, z: b.y + b.h / 2 - H / 2, len: b.h, thick: t, y0: 0, y1, rot: Math.PI / 2, finish: 'wall' },
    );
  }
  return out;
}

/** Each duct as the plan draws it: a dark void crossed corner to corner. */
export function buildShafts(l: UnitLayout): Furnished[] {
  const [W, H] = l.size;
  return (l.shafts ?? []).flatMap((b: Box) => {
    const x = b.x + b.w / 2 - W / 2;
    const z = b.y + b.h / 2 - H / 2;
    const diag = Math.hypot(b.w, b.h) - 0.6;
    const a = Math.atan2(b.h, b.w);
    return [
      { x, z, rot: 0, pieces: [box(0, 0, b.w, b.h, 0.02, '#3c4046', -0.6)] },
      { x, z, rot: a, pieces: [box(0, 0, diag, 0.08, 0.02, '#9aa1a8', -0.57)] },
      { x, z, rot: -a, pieces: [box(0, 0, diag, 0.08, 0.02, '#9aa1a8', -0.57)] },
    ];
  });
}

/** Pieces of one item, in its own frame: W wide, D deep, its back at −D/2. */
function itemPieces(kind: Item['kind'], W: number, D: number): Piece[] {
  const r = Math.min(W, D) / 2;
  switch (kind) {
    case 'bed': {
      const L = D - 0.45;
      const z0 = -D / 2 + 0.45;
      return [
        box(0, -D / 2 + 0.22, W, 0.45, 3.4, MAT.woodLight),
        box(0, z0 + L / 2, W - 0.1, L, 1.0, MAT.woodLight),
        box(0, z0 + L / 2, W - 0.25, L - 0.2, 0.6, MAT.linen, 1.0),
        box(0, z0 + L * 0.6, W - 0.15, L * 0.72, 0.15, MAT.fabric, 1.6),
        box(0, z0 + L - 0.55, W - 0.1, 0.8, 0.18, MAT.sage, 1.62),
        box(-W / 4, z0 + 0.75, W / 2 - 0.45, 1.15, 0.4, MAT.pillow, 1.6),
        box(W / 4, z0 + 0.75, W / 2 - 0.45, 1.15, 0.4, MAT.pillow, 1.6),
      ];
    }
    case 'nightstand':
      return [box(0, 0, W - 0.1, D - 0.1, 1.9, MAT.woodLight), cyl(0, 0, r * 0.5, 0.9, MAT.shade, 1.9, true)];
    case 'wardrobe': {
      const n = Math.max(2, Math.round(W / 1.8));
      return [
        box(0, 0, W, D, 7.2, MAT.oak),
        ...Array.from({ length: n - 1 }, (_, i) => box(-W / 2 + (W * (i + 1)) / n, D / 2 + 0.01, 0.05, 0.04, 4.6, MAT.wood, 0.4)),
      ];
    }
    case 'loungeChair':
      return [
        cyl(0, 0.1, r * 0.95, 1.25, MAT.linen),
        box(0, -D / 2 + 0.35, W * 0.86, 0.5, 2.55, MAT.fabric),
        box(-W / 2 + 0.3, 0, 0.4, D * 0.7, 1.9, MAT.fabric),
        box(W / 2 - 0.3, 0, 0.4, D * 0.7, 1.9, MAT.fabric),
        cyl(0, 0.2, r * 0.7, 0.25, MAT.pillow, 1.25),
      ];
    case 'sideTable':
      return [cyl(0, 0, r, 1.8, MAT.woodLight), cyl(0, 0, r * 0.55, 0.9, MAT.shade, 1.8, true)];
    case 'plant':
      return plant(0, 0, Math.min(W, D) / 1.5);
    case 'rug':
      return [box(0, 0, W, D, 0.04, MAT.rug)];
    case 'tv':
      return [box(0, 0, W, Math.max(D, 0.35), 1.3, MAT.wood), box(0, -D / 2 + 0.06, W * 0.92, 0.1, 2.3, MAT.dark, 2.7)];
    case 'sofa': {
      const n = W > 6.75 ? 3 : 2;
      const cw = (W - 1.4) / n;
      return [
        box(0, 0, W, D, 1.35, MAT.fabricDark),
        box(0, -D / 2 + 0.4, W, 0.8, 2.75, MAT.fabric),
        box(-W / 2 + 0.35, 0, 0.7, D, 2.0, MAT.fabric),
        box(W / 2 - 0.35, 0, 0.7, D, 2.0, MAT.fabric),
        ...Array.from({ length: n }, (_, i) => box(-W / 2 + 0.7 + cw * (i + 0.5), 0.25, cw - 0.12, D - 1.0, 0.35, MAT.fabric, 1.35)),
      ];
    }
    case 'armchair':
      return [
        box(0, 0, W, D, 1.35, MAT.fabricDark),
        box(0, -D / 2 + 0.35, W, 0.7, 2.6, MAT.fabric),
        box(-W / 2 + 0.3, 0, 0.6, D, 2.0, MAT.fabric),
        box(W / 2 - 0.3, 0, 0.6, D, 2.0, MAT.fabric),
      ];
    case 'coffeeTable':
      return [box(0, 0, W, D, 1.2, MAT.woodLight)];
    case 'diningTable':
      return [box(0, 0, W, D, 0.18, MAT.oak, 2.35), box(0, 0, W * 0.3, D * 0.55, 2.35, MAT.wood), ball(0, 0, 0.35, MAT.leafLight, 2.5)];
    case 'chair':
      return [box(0, 0.1, W * 0.9, D * 0.8, 1.55, MAT.stone), box(0, -D / 2 + 0.12, W * 0.9, 0.22, 1.5, MAT.stone, 1.55)];
    case 'console':
      return [box(0, 0, W, D, 2.7, MAT.wood)];
    case 'counter':
      return [box(0, 0, W, D, 3, MAT.stone), box(0, D / 2 - 0.05, W, 0.06, 2.6, MAT.oak, 0.2)];
    case 'hob':
      return [box(0, 0, W * 0.9, D * 0.7, 0.05, MAT.dark, 3)];
    case 'sink':
      return [box(0, 0, W, D, 3, MAT.stone), box(0, 0.1, W * 0.7, D * 0.5, 0.06, MAT.metal, 2.96), cyl(0, -D / 2 + 0.3, 0.1, 0.9, MAT.metal, 3)];
    case 'fridge':
      return [box(0, 0, W, D, 6.3, MAT.metal)];
    case 'washer':
      return [box(0, 0, W, D, 2.8, MAT.ceramic), cyl(0, 0.1, r * 0.6, 0.03, MAT.metal, 2.8)];
    case 'wc':
      return [box(0, -D / 2 + 0.35, W * 0.9, 0.7, 2.6, MAT.ceramic), cyl(0, 0.3, Math.min(W, D * 0.65) / 2, 1.3, MAT.ceramic)];
    case 'basin':
      return [box(0, 0, W, D, 2.8, MAT.stone), cyl(0, 0.1, r * 0.6, 0.15, MAT.ceramic, 2.8), box(0, -D / 2 + 0.03, W * 0.9, 0.06, 1.8, '#d8e2e6', 3.4)];
    case 'shower':
      return [box(0, 0, W, D, 0.1, MAT.water), { shape: 'box', x: 0, z: D / 2, y: 0, w: W, d: 0.06, h: 6.5, color: 'glass' }];
    case 'planter': {
      const out: Piece[] = [box(0, 0, W, D, 1.5, MAT.pot)];
      for (let x = -W / 2 + 0.6; x < W / 2 - 0.3; x += 1.4) out.push(ball(x, 0, Math.min(0.62, D * 0.6), (x * 7) % 2 > 1 ? MAT.leaf : MAT.leafLight, 1.3));
      return out;
    }
    case 'roundTable':
      return [cyl(0, 0, r, 1.6, MAT.woodLight)];
    // The brief's built-ins and standing pieces, kept below the cut walls.
    case 'crockery':
    case 'tallCabinet':
    case 'appliance':
      return [box(0, 0, W, D, WALL_H - 0.1, MAT.wood)];
    case 'shoeCabinet':
      return [box(0, 0, W, D, 2.7, MAT.wood, 0.5)];
    case 'panel':
      return [box(0, 0, W, D, 3.3, MAT.wood)];
    case 'dresser':
      return [box(0, 0, W, D, 0.9, MAT.wood, 2.2), box(0, 0, W, D, 0.06, MAT.stone, 3.1)];
    case 'stool':
      return [cyl(0, 0, r * 0.9, 1.5, MAT.oak)];
    case 'bench':
      return [box(0, 0, W, D, 1.5, MAT.oak), box(W * 0.2, 0, W * 0.35, D + 0.04, 0.08, MAT.cognac, 1.5)];
    case 'desk':
      return [box(0, 0, W, D, 0.12, MAT.wood, 2.4), box(-W / 2 + 0.1, 0, 0.12, D, 2.4, MAT.wood), box(0, D / 2 + 0.7, 1.5, 1.4, 1.5, MAT.oak)];
    case 'windowSeat':
      return [box(0, 0, W, D, 1.5, MAT.oak), box(0, 0.05, W - 0.2, D - 0.3, 0.3, MAT.pillow, 1.5)];
    case 'plantTall':
      return plant(0, 0, Math.min(W, D) / 1.1);
    case 'mirrorOval':
      return [box(0, 0, W * 0.9, 0.12, WALL_H - 0.3, MAT.wood)];
    case 'ac':
    case 'art':
    case 'mirror':
    case 'mirrorTall':
    case 'mirrorArch':
    case 'shelf':
    case 'photos':
    case 'pendant':
    case 'sconce':
    case 'uppers':
    case 'purifier':
    case 'rack':
    case 'garden':
    case 'lantern':
      // Wall-mounted or hanging above the cut walls: shown only when you step inside.
      return [];
  }
}

/** The furniture exactly where the plan draws it. */
export function furnishItems(l: UnitLayout): Furnished[] {
  const [W0, H0] = l.size;
  return (l.furniture ?? []).map((f) => {
    const a = ANGLE[f.back];
    const turned = a === 90 || a === 270;
    return {
      x: f.x + f.w / 2 - W0 / 2,
      z: f.y + f.d / 2 - H0 / 2,
      rot: (-a * Math.PI) / 180,
      pieces: itemPieces(f.kind, turned ? f.d : f.w, turned ? f.w : f.d),
    };
  });
}

/** Where the front door is: its two jambs and middle on the plan, and the way into the home. */
export function entryOf(l: UnitLayout): { a: Pt; b: Pt; at: Pt; inward: Pt } | null {
  const o = l.openings.find((x) => x.kind === 'entry');
  if (!o) return null;
  const at: Pt = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
  const [W, H] = l.size;
  const horiz = Math.abs(o.a[1] - o.b[1]) < 0.05;
  const inward: Pt = horiz ? [0, at[1] > H / 2 ? -1 : 1] : [at[0] > W / 2 ? -1 : 1, 0];
  return { a: o.a, b: o.b, at, inward };
}

export const DOOR_HEIGHT = Math.min(DOOR_H, WALL_H);
