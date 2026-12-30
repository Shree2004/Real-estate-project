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
/** Rooms you pass through on the way to others. */
export const PASSAGE = /hall|passage/i;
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

/** What a doorway can stand behind, unseen: as tall as you, and solid. */
const HIDES = new Set(['wardrobe', 'crockery', 'fridge', 'appliance', 'tallCabinet']);

/**
 * The part of a doorway you can see from where you stand, as near its middle as may be, or else
 * the floor just before it; null when it's round a corner (the room's own walls, or a cupboard
 * or a fridge, are in the way).
 */
export function sightOf(layout: UnitLayout, room: LayoutRoom, here: Pt, e: Exit): Pt | null {
  const [a, b] = e.ends;
  // Half a foot wider all round, so a marker isn't left hanging on the edge of one.
  const tall = (layout.furniture ?? [])
    .filter((f) => HIDES.has(f.kind))
    .map((f) => ({ x: f.x - 0.5, y: f.y - 0.5, w: f.w + 1, d: f.d + 1 }))
    .filter((f) => here[0] < f.x || here[0] > f.x + f.w || here[1] < f.y || here[1] > f.y + f.d);
  const walls = room.outline.map((q, i) => [q, room.outline[(i + 1) % room.outline.length]] as [Pt, Pt]).filter(([c, d]) => segDist(e.at, c, d) > 0.05);
  const clear = (p: Pt) =>
    !walls.some(([c, d]) => crosses(here, p, c, d)) &&
    !tall.some((f) => crosses(here, p, [f.x, f.y], [f.x + f.w, f.y + f.d]) || crosses(here, p, [f.x + f.w, f.y], [f.x, f.y + f.d]));
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n: Pt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  const into = contains(room.outline, [e.at[0] + n[0] * 0.5, e.at[1] + n[1] * 0.5]) ? 1 : -1;
  for (const before of [0, 1.5, 2.5, 3.5])
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
      const p: Pt = [a[0] + (b[0] - a[0]) * t + n[0] * into * before, a[1] + (b[1] - a[1]) * t + n[1] * into * before];
      if (clear(p)) return p;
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
  /** In a passage: how open the view is facing a bearing (0–1). */
  open?: (bearing: number) => number;
  /** How far the view reaches above and below eye level (radians). */
  lat: number;
  /** A room of a few steps across (toilets, utility, kitchen, foyer): seen wider, and nearly to your feet. */
  small: boolean;
}

const views = new WeakMap<UnitLayout, DoorView[]>();
/** How far round you can turn in every room: 340°, all but a sliver of the doorway at your back. */
const SPAN = (340 * Math.PI) / 180;
/** Rooms under this many square feet are small: everything in them is close by, much of it below eye level. */
const SMALL = 90;
/** How far up and down the renders reach: nearly floor to ceiling in small rooms. */
const LAT = { small: (80 * Math.PI) / 180, large: (58 * Math.PI) / 180 };
/** About as much as a screen shows at once, side to side, in a small room. */
const GLANCE = (100 * Math.PI) / 180;

const areaOf = (outline: Pt[]) => Math.abs(outline.reduce((s, [x, y], i) => s + x * outline[(i + 1) % outline.length][1] - outline[(i + 1) % outline.length][0] * y, 0)) / 2;

/**
 * Each room as you'd first see it: standing just inside the door you come in by on the way
 * from the front door, looking into the room, with all but the 20° at your back in view.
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
    const small = areaOf(room.outline) < SMALL;
    const lat = small ? LAT.small : LAT.large;
    if (!p) {
      out[ri] = { from: -1, via: layout.openings[0], at: centre, yaw: 0, span: SPAN, look: 0, lat, small };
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
    let yaw = yawAt(at);
    let look = yaw;
    let open: DoorView['open'];
    if (PASSAGE.test(room.name)) {
      // A hall is for passing through: stand where its ways cross, with the most doorways in
      // sight, clear of the walls. Not at its edge, where arriving feels like leaving again.
      const doors = layout.openings.filter((o) => (o.kind === 'door' || o.kind === 'open') && sidesOf(layout, o).includes(ri));
      const sees = (q: Pt, o: Opening) => !walls.some(([c, d]) => segDist(mid(o), c, d) > 0.05 && crosses(q, mid(o), c, d));
      // (Its open sides aren't walls: standing near one of those crowds nothing.)
      const sides = walls.flatMap(([a, b]) => {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const along = (q: Pt) => ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / len;
        const gaps = doors.filter((o) => o.kind === 'open' && segDist(o.a, a, b) < 0.05 && segDist(o.b, a, b) < 0.05).map((o) => [along(o.a), along(o.b)].sort((p, q) => p - q));
        let left = [[0, len]];
        for (const [g0, g1] of gaps) left = left.flatMap(([p, q]) => [[p, Math.min(q, g0)], [Math.max(p, g1), q]]).filter(([p, q]) => q - p > 0.05);
        const pt = (t: number): Pt => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
        return left.map(([p, q]) => [pt(p), pt(q)] as [Pt, Pt]);
      });
      const roomy = (q: Pt) => Math.min(...sides.map(([a, b]) => segDist(q, a, b))) - 0.8;
      best = -Infinity;
      for (let x = B.x + 1; x < B.x + B.w; x += 0.5)
        for (let y = B.y + 1; y < B.y + B.h; y += 0.5) {
          const q: Pt = [x, y];
          const c = clear(q);
          if (c < 0.6) continue;
          let open = 0;
          for (let i = 0; i < 32; i++) open += 1 - Math.exp(-reach(q, (i / 32) * 2 * Math.PI) / 5);
          const score = doors.filter((o) => sees(q, o)).length + (open / 32) * 6 + Math.min(c, 1.6) + Math.min(roomy(q), 1) * 2;
          if (score > best) {
            best = score;
            at = q;
          }
        }
      // Face down its longest run, away from the way you came in.
      const back = bearing(at, m);
      let far = -Infinity;
      for (let i = 0; i < 72; i++) {
        const t = (i / 72) * 2 * Math.PI;
        const run = Math.min(reach(at, t - 0.05), reach(at, t), reach(at, t + 0.05)) - (Math.abs(angleDiff(t, back)) < 1.2 ? 20 : 0);
        if (run > far + 0.01) {
          far = run;
          yaw = t;
        }
      }
      yaw = angleDiff(yaw, 0);
      look = yaw;
      // Its longest run can be a slot between two walls. Landing here (not walking in), face the
      // widest view instead when that shows a good deal more.
      const wideOpen = (t: number) => {
        let sum = 0;
        for (let i = -8; i <= 8; i++) sum += 1 - Math.exp(-reach(at, t + (i / 8) * 0.7) / 5);
        return sum / 17;
      };
      open = wideOpen;
      const turns = Array.from({ length: 49 }, (_, i) => (i / 24 - 1) * (span / 2 - 0.9));
      const most = Math.max(...turns.map((t) => wideOpen(yaw + t)));
      // (Turned no further than it takes: beyond that is the way you came in.)
      if (most > wideOpen(yaw) * 1.25) look = angleDiff(yaw + turns.filter((t) => wideOpen(yaw + t) > most * 0.95).sort((t, u) => Math.abs(t) - Math.abs(u))[0], 0);
    } else if (/foyer|lobby/i.test(room.name)) {
      // A foyer is best seen looking on through its widest open way into the home.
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
    } else if (small && things.length) {
      // A small room is all about what stands in it. Stand where the most of it is in sight, not
      // right on top of any of it, and near enough one way to take in at a glance; then face it.
      const inside = (q: Pt, f: (typeof things)[number]) => q[0] > f.x && q[0] < f.x + f.w && q[1] > f.y && q[1] < f.y + f.d;
      const seen = (q: Pt, f: (typeof things)[number]) => {
        let n = 0;
        for (const [u, v] of [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]]) {
          const t: Pt = [f.x + f.w * u, f.y + f.d * v];
          let free = true;
          // (A shower's glass hides nothing.)
          for (let i = 1; i < 24 && free; i++) {
            const s: Pt = [q[0] + ((t[0] - q[0]) * i) / 24, q[1] + ((t[1] - q[1]) * i) / 24];
            free = !blocks.some((b) => b !== f && b.kind !== 'shower' && inside(s, b));
          }
          if (free) n++;
        }
        return n / 5;
      };
      /** The narrowest sweep that takes in everything: its middle, and how wide it is. */
      const sweep = (q: Pt): [number, number] => {
        const t = things.map((f) => bearing(q, [f.x + f.w / 2, f.y + f.d / 2])).sort((c, d) => c - d);
        let gap = -1;
        let from = 0;
        t.forEach((b, i) => {
          const g = i + 1 < t.length ? t[i + 1] - b : t[0] + 2 * Math.PI - b;
          if (g > gap) {
            gap = g;
            from = i + 1 < t.length ? t[i + 1] : t[0];
          }
        });
        const wideBy = 2 * Math.PI - gap;
        return [angleDiff(from + wideBy / 2, 0), wideBy];
      };
      best = -Infinity;
      for (let x = B.x + 0.75; x < B.x + B.w; x += 0.25)
        for (let y = B.y + 0.75; y < B.y + B.h; y += 0.25) {
          const q: Pt = [x, y];
          if (!contains(room.outline, q)) continue;
          const wall = Math.min(...walls.map(([c, d]) => segDist(q, c, d)));
          let near = 9;
          let sum = 0;
          for (const f of things) {
            const d = Math.hypot(Math.max(f.x - x, 0, x - f.x - f.w), Math.max(f.y - y, 0, y - f.y - f.d));
            near = Math.min(near, d);
            sum += seen(q, f) * (1 - Math.exp(-((d / 2) ** 2)));
          }
          if (wall < 1 || near < 0.9) continue;
          const score = (sum / things.length) * 10 + view(q) * 4 - Math.max(0, sweep(q)[1] - GLANCE) * 2 - Math.hypot(x - m[0], y - m[1]) * 0.12;
          if (score > best) {
            best = score;
            at = q;
          }
        }
      yaw = look = sweep(at)[0];
    }
    out[ri] = { from: p.from, via: p.via, at, yaw, span, look, open, lat, small };
  });
  views.set(layout, out);
  return out;
}

/** The rooms in the order you come to them from the front door: nearest first, by the way you walk. */
export function doorOrder(layout: UnitLayout): number[] {
  const views = doorViews(layout);
  const far = (i: number): number => {
    const { from, via } = views[i];
    if (from < 0) return 0;
    const [a, b] = [mid(views[from].via), mid(via)];
    return far(from) + Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  return layout.rooms.map((_, i) => i).sort((p, q) => far(p) - far(q));
}

// ---------------------------------------------------------------- the renders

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
  /** In a passage: how open the view is facing a bearing (0–1). */
  open?: (bearing: number) => number;
  /** A small room: shown wider, and looking a little further down. */
  small: boolean;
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
    lat: v.lat,
    look: turn(v.look),
    // (Turning is its own undoing, so this takes a bearing here back to the plan as drawn.)
    open: v.open && ((b) => v.open!(turn(b))),
    small: v.small,
    from: v.from,
    flip: mx !== my,
  }));
}

/**
 * What the windows look out on, by floor (tools/render/sky.py): the garden at tree height up
 * to floor 5, then open sky over the city, the city further below from floor 20.
 */
export const outsideView = (floor: number) => `/walk/outside/${floor <= 5 ? 'garden' : floor < 20 ? 'sky-mid' : 'sky-high'}.jpg`;
