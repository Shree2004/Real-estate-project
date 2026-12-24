import { bounds, contains, innerPoint, liftOf, type LayoutRoom, type Opening, type Pt, type UnitLayout } from '@re/shared';

/**
 * S4 — standing inside a home, one room at a time, as you'd first see it: just inside its
 * door on the way in from the front door. Each room is a photoreal render from there (made
 * offline from the plan; see tools/render). Doorways in view lead on to the next rooms.
 * Balconies are seen through their glass doors but are not places to stand.
 */

/** The places you can stand: the rooms, not the balconies. */
export const spacesOf = (layout: UnitLayout): LayoutRoom[] => layout.rooms;

// ---------------------------------------------------------------- addresses

/** URL names for the rooms ("master-bedroom", "toilet-2"). */
export function roomSlugs(layout: UnitLayout): string[] {
  const seen = new Map<string, number>();
  return spacesOf(layout).map((r) => {
    const base =
      r.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'room';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

// ---------------------------------------------------------------- directions

/**
 * Headings are compass bearings in radians: 0 is north (up the plan),
 * π/2 is east (right). The plan's y runs down, so north is −y.
 */
export const bearing = ([x1, y1]: Pt, [x2, y2]: Pt) => Math.atan2(x2 - x1, -(y2 - y1));

const segDist = ([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt) => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

const TALL = new Set(['wardrobe', 'crockery', 'fridge', 'appliance', 'tallCabinet', 'plantTall', 'shower']);

const mid = (o: Opening): Pt => [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
const width = (o: Opening) => Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]);

/** The rooms (index into rooms then outdoor) on each side of an opening; −1 for outside the home. */
export function sidesOf(layout: UnitLayout, o: Opening): [number, number] {
  const all = [...layout.rooms, ...layout.outdoor];
  const [mx, my] = mid(o);
  const len = width(o) || 1;
  const nx = -(o.b[1] - o.a[1]) / len;
  const ny = (o.b[0] - o.a[0]) / len;
  const at = (k: number): number => all.findIndex((r) => contains(r.outline, [mx + nx * k, my + ny * k]));
  return [at(0.9), at(-0.9)];
}

export interface Exit {
  /** Index into the rooms. */
  to: number;
  kind: Opening['kind'];
  /** Compass bearing from where you stand to the doorway. */
  yaw: number;
  /** How far the doorway is, in feet, and where it is: its middle and its two sides. */
  dist: number;
  at: Pt;
  ends: [Pt, Pt];
  label: string;
}

/** Doorways out of a room into the next rooms, as seen from where you stand: one per neighbour, the nearest doorway. */
export function exitsOf(layout: UnitLayout, index: number, here: Pt): Exit[] {
  const rooms = layout.rooms;
  const best = new Map<number, { o: Opening; d: number }>();
  for (const o of layout.openings) {
    if (o.kind === 'window' || o.kind === 'entry' || o.kind === 'slider') continue;
    const [a, b] = sidesOf(layout, o);
    const other = a === index ? b : b === index ? a : -2;
    if (other < 0 || other >= rooms.length) continue;
    const m = mid(o);
    const d = Math.hypot(m[0] - here[0], m[1] - here[1]);
    const prev = best.get(other);
    if (!prev || d < prev.d) best.set(other, { o, d });
  }
  const exits = [...best.entries()].map(([to, { o, d }]) => ({
    to,
    kind: o.kind,
    yaw: bearing(here, mid(o)),
    dist: d,
    at: mid(o),
    ends: [o.a, o.b] as [Pt, Pt],
    label: rooms[to].name,
  }));
  // Keep arrows that point almost the same way from sitting on each other.
  exits.sort((p, q) => p.yaw - q.yaw);
  for (let i = 1; i < exits.length; i++) {
    const gap = angleDiff(exits[i].yaw, exits[i - 1].yaw);
    if (Math.abs(gap) < 0.45) {
      exits[i - 1].yaw -= (0.45 - Math.abs(gap)) / 2;
      exits[i].yaw += (0.45 - Math.abs(gap)) / 2;
    }
  }
  return exits;
}

export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

const orient = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
const crosses = (p: Pt, q: Pt, c: Pt, d: Pt) => orient(p, q, c) * orient(p, q, d) < -1e-9 && orient(c, d, p) * orient(c, d, q) < -1e-9;

/**
 * The part of a doorway you can see from where you stand, as near its middle as may be; null
 * when it's round a corner (the room's own walls are in the way).
 */
export function sightOf(room: LayoutRoom, here: Pt, e: Exit): Pt | null {
  const [a, b] = e.ends;
  const walls = room.outline.map((q, i) => [q, room.outline[(i + 1) % room.outline.length]] as [Pt, Pt]).filter(([c, d]) => segDist(e.at, c, d) > 0.05);
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
    const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!walls.some(([c, d]) => crosses(here, p, c, d))) return p;
  }
  return null;
}

// ---------------------------------------------------------------- views from the doorway

export interface DoorView {
  /** The room you come in from (−1: from outside, through the front door) and by which opening. */
  from: number;
  via: Opening;
  /** Where you stand, just inside that opening, at eye height. */
  at: Pt;
  /** The bearing the view is centred on, and how far round it reaches in all (radians). */
  yaw: number;
  span: number;
  /** Which way to face on arriving (within the span): into the room, or for a passage, on into the home. */
  look: number;
}

const views = new WeakMap<UnitLayout, DoorView[]>();
/** How far round you can turn in every room: 320°, all but the doorway at your back. */
const SPAN = (320 * Math.PI) / 180;

/**
 * Each room as you'd first see it: standing just inside the door you come in by on the way
 * from the front door, looking into the room, with all but the 40° at your back in view.
 */
export function doorViews(layout: UnitLayout): DoorView[] {
  const known = views.get(layout);
  if (known) return known;
  const rooms = layout.rooms;
  const out: DoorView[] = [];
  const entry = layout.openings.find((o) => o.kind === 'entry');
  const start = entry ? sidesOf(layout, entry).find((i) => i >= 0 && i < rooms.length) ?? 0 : 0;
  // Walk out from the front door, room by room, through doors and open passages.
  const parent = new Map<number, { from: number; via: Opening }>();
  if (entry) parent.set(start, { from: -1, via: entry });
  const queue = [start];
  while (queue.length) {
    const r = queue.shift()!;
    const ways = layout.openings
      .filter((o) => o.kind === 'door' || o.kind === 'open')
      .map((o) => ({ o, s: sidesOf(layout, o) }))
      .filter(({ s }) => s.includes(r))
      // Doors before open passages, wider first.
      .sort((p, q) => Number(p.o.kind === 'open') - Number(q.o.kind === 'open') || width(q.o) - width(p.o));
    for (const { o, s } of ways) {
      const next = s[0] === r ? s[1] : s[0];
      if (next < 0 || next >= rooms.length || parent.has(next)) continue;
      parent.set(next, { from: r, via: o });
      queue.push(next);
    }
  }
  rooms.forEach((room, ri) => {
    const p = parent.get(ri) ?? (entry ? { from: -1, via: entry } : null);
    const B = bounds(room.outline);
    const centre = innerPoint(room.outline);
    if (!p) {
      out[ri] = { from: -1, via: layout.openings[0], at: centre, yaw: 0, span: SPAN, look: 0 };
      return;
    }
    const m = mid(p.via);
    const L = width(p.via) || 1;
    let n: Pt = [-(p.via.b[1] - p.via.a[1]) / L, (p.via.b[0] - p.via.a[0]) / L];
    if (!contains(room.outline, [m[0] + n[0] * 0.5, m[1] + n[1] * 0.5])) n = [-n[0], -n[1]];
    // How deep the room is straight in from the doorway.
    let depth = 0.5;
    while (depth < Math.max(B.w, B.h) && contains(room.outline, [m[0] + n[0] * (depth + 0.25), m[1] + n[1] * (depth + 0.25)])) depth += 0.25;
    // Just inside the doorway, stepping in further or a little aside until clear of the
    // walls and the furniture (a camera inside a cabinet sees nothing).
    // (Doors open into the room are swung right back in its render, so their leaves are no obstacle.)
    const things = (layout.furniture ?? []).filter((f) => liftOf(f)[0] < 6.2 && f.kind !== 'rug' && contains(room.outline, [f.x + f.w / 2, f.y + f.d / 2]));
    const walls = room.outline.map((q, i) => [q, room.outline[(i + 1) % room.outline.length]] as [Pt, Pt]);
    const clear = ([x, y]: Pt) => {
      if (!contains(room.outline, [x, y])) return -1;
      const wall = Math.min(...walls.map(([a, b]) => segDist([x, y], a, b)));
      const near = Math.min(9, ...things.map((f) => Math.hypot(Math.max(f.x - x, 0, x - f.x - f.w), Math.max(f.y - y, 0, y - f.y - f.d)) - (TALL.has(f.kind) ? 0.6 : 0)));
      return Math.min(wall - 0.8, near - 0.5);
    };
    // Look into the room: halfway between straight in and towards its middle.
    const a = Math.atan2(n[0], -n[1]);
    const yawAt = (q: Pt) => a + angleDiff(bearing(q, centre), a) * 0.5;
    const span = SPAN;
    // How open the view is from a point (0–1): along each line of sight, how far the eye carries
    // before a wall or anything standing at eye height (wardrobes, the fridge, wall cabinets).
    // A surface a foot or two away fills the picture, so near ones count heavily against; the
    // middle of the view, where you look first, counts double.
    const blocks = things.filter((f) => TALL.has(f.kind) || liftOf(f)[0] >= 3);
    const cross = (u: Pt, v: Pt) => u[0] * v[1] - u[1] * v[0];
    const reach = (q: Pt, t: number) => {
      const dir: Pt = [Math.sin(t), -Math.cos(t)];
      let r = 14;
      for (const [c, e] of walls) {
        const ce: Pt = [e[0] - c[0], e[1] - c[1]];
        const den = cross(dir, ce);
        if (Math.abs(den) < 1e-9) continue;
        const qc: Pt = [c[0] - q[0], c[1] - q[1]];
        const k = cross(qc, ce) / den;
        const u = cross(qc, dir) / den;
        if (k > 1e-6 && u >= 0 && u <= 1) r = Math.min(r, k);
      }
      for (const f of blocks) {
        let lo = 0;
        let hi = r;
        for (const [o, d, min, max] of [
          [q[0], dir[0], f.x, f.x + f.w],
          [q[1], dir[1], f.y, f.y + f.d],
        ]) {
          if (Math.abs(d) < 1e-9) {
            if (o < min || o > max) hi = -1;
            continue;
          }
          const t1 = (min - o) / d;
          const t2 = (max - o) / d;
          lo = Math.max(lo, Math.min(t1, t2));
          hi = Math.min(hi, Math.max(t1, t2));
        }
        if (hi >= lo) r = Math.min(r, lo);
      }
      return r;
    };
    const view = (q: Pt) => {
      const y = yawAt(q);
      let sum = 0;
      let all = 0;
      for (let i = -12; i <= 12; i++) {
        const off = (i / 12) * (span / 2);
        const w = 1 + Math.cos(off);
        sum += (1 - Math.exp(-reach(q, y + off) / 2.5)) * w;
        all += w;
      }
      return sum / all;
    };
    // Just inside the doorway, stepping in or aside, for the clearest view of the room while
    // staying near the door, and clear of the walls and the furniture.
    const d0 = Math.min(2.6, Math.max(1.2, depth * 0.2));
    const wide = Math.max(B.w, B.h) / 2;
    let at: Pt = [m[0] + n[0] * d0, m[1] + n[1] * d0];
    let best = -Infinity;
    for (let d = d0; d <= Math.max(d0, depth * 0.6); d += 0.25)
      for (let side = -wide; side <= wide; side += 0.5) {
        const q: Pt = [m[0] + n[0] * d - n[1] * side, m[1] + n[1] * d + n[0] * side];
        const c = clear(q);
        if (c === -1) continue;
        const score = c < 0 ? c * 10 - 100 : view(q) * 10 + Math.min(c, 0.8) - (d - d0) * 0.5 - Math.abs(side) * 0.25;
        if (score > best) {
          best = score;
          at = q;
        }
      }
    const yaw = yawAt(at);
    // A foyer or hall is best seen looking on through its widest open way into the home.
    let look = yaw;
    if (/foyer|hall|passage|lobby/i.test(room.name)) {
      const on = layout.openings
        .filter((o) => o.kind === 'open' && o !== p.via && sidesOf(layout, o).includes(ri))
        .sort((q, r) => width(r) - width(q))[0];
      if (on) {
        const t = bearing(at, mid(on));
        const off = angleDiff(t, yaw);
        // (The viewer itself stops the view short of the render's edge, by the screen's shape.)
        const lim = span / 2 - 0.3;
        look = yaw + Math.max(-lim, Math.min(lim, off));
      }
    }
    out[ri] = { from: p.from, via: p.via, at, yaw, span, look };
  });
  views.set(layout, out);
  return out;
}

// ---------------------------------------------------------------- the renders

/** How far the renders reach above and below eye level (tools/render: --lat 48). */
export const RENDER_LAT = (48 * Math.PI) / 180;

export interface RoomShot {
  /** The room's render: a partial equirectangular panorama from its doorway, clear glass left transparent. */
  url: string;
  /** A small all-round render from the same spot, for walking (it fills in round the main one). */
  fill: string;
  /** Where you stand, in this home as placed on the floor. */
  at: Pt;
  /** The bearing of the render's middle, how far round it reaches, and how far up and down. */
  yaw: number;
  span: number;
  lat: number;
  /** Which way to face on arriving. */
  look: number;
  /** The room you come in from (−1: the front door). */
  from: number;
  /** The home is placed mirror-wise: show the render flipped left to right. */
  flip: boolean;
}

/**
 * Each room's render for a home. Renders are made once per home type, from its plan as
 * drawn; a home placed mirror-wise on the floor sees them turned and flipped to match.
 * `set` names the folder under /walk (the home type: "3bhk", "2bhk").
 */
export function roomShots(drawn: UnitLayout, set: string, mx: boolean, my: boolean): RoomShot[] {
  const [W, H] = drawn.size;
  const slugs = roomSlugs(drawn);
  // A mirror across x turns bearing b to −b; across y, to π − b; both, half way round.
  const turn = (b: number) => (mx && my ? b + Math.PI : mx ? -b : my ? Math.PI - b : b);
  return doorViews(drawn).map((v, i) => ({
    url: `/walk/${set}/${slugs[i]}.webp`,
    fill: `/walk/${set}/${slugs[i]}.all.webp`,
    at: [mx ? W - v.at[0] : v.at[0], my ? H - v.at[1] : v.at[1]],
    yaw: turn(v.yaw),
    span: v.span,
    lat: RENDER_LAT,
    look: turn(v.look),
    from: v.from,
    flip: mx !== my,
  }));
}

/**
 * What the windows look out on, by floor (tools/render/sky.py): the garden at tree height up
 * to floor 5, then open sky over the city, the city further below from floor 20.
 */
export const outsideView = (floor: number) => `/walk/outside/${floor <= 5 ? 'garden' : floor < 20 ? 'sky-mid' : 'sky-high'}.jpg`;
