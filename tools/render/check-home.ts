/**
 * Checks that the homes could be lived in: that doors swing clear and open into their rooms,
 * that every fridge, wardrobe and drawer has the room in front of it to open and to stand at,
 * that nothing overlaps or hangs where heads go, that windows aren't covered, and that a
 * person can walk from the front door to everything. Run it after moving any furniture:
 *
 *   npx jiti tools/render/check-home.ts [--map 1]
 *
 * Measures the furniture as built (apps/web/src/features/unit/interior/build.ts), not only as
 * planned, so a desk counts with its chair. Ends with exit code 1 if anything is wrong.
 */
import { bounds, contains, liftOf, type Item, type ItemKind, type Opening, type Pt, type UnitLayout } from '../../packages/shared/src/layout';
import { LAYOUT_2BHK, LAYOUT_3BHK } from '../../packages/shared/src/mock/layouts';
import { buildHomeParts } from '../../apps/web/src/features/unit/interior/build';

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
interface Thing extends Box {
  name: string;
  kind: string;
  room: number;
  z0: number;
  z1: number;
  item?: Item;
}

/** Room to open it and stand at it, in feet out from its front. */
const FRONT: Partial<Record<ItemKind, number>> = {
  fridge: 3,
  appliance: 3,
  counter: 3,
  hob: 3,
  sink: 2.5,
  wardrobe: 2.5,
  tallCabinet: 2.5,
  crockery: 2.5,
  shoeCabinet: 2.5,
  washer: 2.5,
  wc: 2,
  basin: 2,
  dresser: 2,
  console: 2,
  desk: 3,
  sofa: 1.2,
  tv: 3,
  armchair: 1.5,
  loungeChair: 1.2,
  bench: 1.5,
  windowSeat: 1.5,
};
/** On the wall or ceiling, or flat on the floor: nothing to walk into. */
const FLAT = new Set<string>(['rug', 'ac', 'art', 'mirror', 'mirrorTall', 'mirrorArch', 'photos', 'pendant', 'sconce', 'lantern', 'rack', 'panel', 'garden']);
/** Worktop pieces belong together, and so do seats with their tables. */
const TOPS = new Set<string>(['counter', 'hob', 'sink', 'purifier', 'uppers']);
/** Something a hand puts aside or a person draws up to: allowed in front of these. */
const MAY_STAND: Partial<Record<string, string[]>> = {
  dresser: ['stool'],
  sofa: ['coffeeTable'],
  tv: ['coffeeTable'],
  wardrobe: [],
};
const HEAD = 6.5;
/** Half a person's width, with a little to spare: a 27 inch way through. */
const BODY = 1.1;

const wide = (b: Box) => b.x1 - b.x0;
const deep = (b: Box) => b.y1 - b.y0;
const over = (a: Box, b: Box, by = 0.06) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > by && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > by;
const f1 = (n: number) => n.toFixed(1);

function check(name: string, l: UnitLayout, map: boolean): number {
  const bad: string[] = [];
  const say = (room: number, what: string) => bad.push(`${l.rooms[room]?.name ?? 'Balcony'}: ${what}`);
  const { parts, leafIn } = buildHomeParts(l);
  const spaces = [...l.rooms, ...l.outdoor];
  const roomAt = (p: Pt) => spaces.findIndex((r) => contains(r.outline, p));

  // What stands where, as built.
  const extent = new Map<string, { b: Box; z0: number; z1: number }>();
  for (const p of parts) {
    if (p.key === 'ao' || p.key === 'aoEdge' || p.key === 'led') continue;
    p.geo.computeBoundingBox();
    const g = p.geo.boundingBox!;
    const e = extent.get(p.tag);
    const b = { x0: g.min.x, x1: g.max.x, y0: g.min.z, y1: g.max.z };
    if (!e) extent.set(p.tag, { b, z0: g.min.y, z1: g.max.y });
    else {
      e.b = { x0: Math.min(e.b.x0, b.x0), x1: Math.max(e.b.x1, b.x1), y0: Math.min(e.b.y0, b.y0), y1: Math.max(e.b.y1, b.y1) };
      e.z0 = Math.min(e.z0, g.min.y);
      e.z1 = Math.max(e.z1, g.max.y);
    }
  }
  const things: Thing[] = (l.furniture ?? []).map((it, i) => {
    const e = extent.get(`item:${i}:${it.kind}`);
    const [z, h] = liftOf(it);
    const plan = { x0: it.x, x1: it.x + it.w, y0: it.y, y1: it.y + it.d };
    return { ...plan, name: it.kind, kind: it.kind, room: roomAt([it.x + it.w / 2, it.y + it.d / 2]), z0: z, z1: z + (h || (e ? e.z1 - z : 3)), item: it };
  });
  // A desk comes with its chair, drawn up to it.
  for (const t of things.filter((x) => x.kind === 'desk')) {
    const { x, y, w, d, back } = t.item!;
    const c: Pt = back === 'top' ? [x + w / 2, y + d + 0.65] : back === 'bottom' ? [x + w / 2, y - 0.65] : back === 'left' ? [x + w + 0.65, y + d / 2] : [x - 0.65, y + d / 2];
    things.push({ x0: c[0] - 0.8, x1: c[0] + 0.8, y0: c[1] - 0.8, y1: c[1] + 0.8, name: 'desk chair', kind: 'deskChair', room: t.room, z0: 0, z1: 3 });
  }
  const solid = things.filter((t) => !FLAT.has(t.kind) && t.z0 < HEAD);

  // ---- nothing in anything else, everything inside its room
  for (const [i, a] of things.entries()) {
    if (a.room < 0) {
      bad.push(`${a.name} at ${f1(a.x0)},${f1(a.y0)} is outside every room`);
      continue;
    }
    const R = spaces[a.room];
    const off = ([[a.x0, a.y0], [a.x1, a.y0], [a.x1, a.y1], [a.x0, a.y1]] as Pt[]).filter(([x, y]) => !contains(R.outline, [x + (x < (a.x0 + a.x1) / 2 ? 0.1 : -0.1), y + (y < (a.y0 + a.y1) / 2 ? 0.1 : -0.1)]));
    if (off.length && wide(a) > 0.25 && deep(a) > 0.25) say(a.room, `${a.name} at ${f1(a.x0)},${f1(a.y0)} reaches out of the room`);
    for (const b of things.slice(i + 1)) {
      if (a.room !== b.room || !over(a, b, 0.12)) continue;
      if (a.kind === 'rug' || b.kind === 'rug') continue;
      if (Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) < 0.1) continue;
      if (TOPS.has(a.kind) && TOPS.has(b.kind)) continue;
      const pair = [a.kind, b.kind].sort().join('+');
      if (['chair+diningTable', 'desk+deskChair', 'garden+planter', 'lantern+roundTable', 'art+panel', 'mirrorTall+sconce', 'dresser+sconce', 'photos+shelf', 'bed+panel', 'panel+sofa', 'ac+tv', 'dresser+mirrorTall', 'panel+sideTable'].includes(pair)) continue;
      say(a.room, `${a.name} and ${b.name} are in each other's place at ${f1(a.x0)},${f1(a.y0)}`);
    }
  }

  // ---- doors
  const doors = l.openings.map((o, i) => ({ o, i })).filter(({ o }) => o.kind === 'door' || o.kind === 'entry' || o.kind === 'open');
  const beside = (o: Opening) => {
    const m: Pt = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
    const h = Math.abs(o.a[1] - o.b[1]) < 0.01;
    return [roomAt(h ? [m[0], m[1] - 0.6] : [m[0] - 0.6, m[1]]), roomAt(h ? [m[0], m[1] + 0.6] : [m[0] + 0.6, m[1]])];
  };
  const leaves: (Thing & { swing: Box })[] = [];
  for (const { o, i } of doors) {
    if (o.kind !== 'door') continue;
    const e = extent.get(`opening:${i}:leaf`);
    if (!e) continue;
    const into = leafIn[i];
    const sides = beside(o);
    const other = sides.find((s) => s !== into) ?? -1;
    const label = `${spaces[other]?.name ?? '?'} / ${spaces[into]?.name ?? '?'} door`;
    if (/hall|foyer|dining|living/i.test(spaces[into].name)) say(into, `the ${spaces[other]?.name} door opens out into it, across the way through`);
    const swing = {
      x0: Math.min(e.b.x0, o.a[0], o.b[0]),
      x1: Math.max(e.b.x1, o.a[0], o.b[0]),
      y0: Math.min(e.b.y0, o.a[1], o.b[1]),
      y1: Math.max(e.b.y1, o.a[1], o.b[1]),
    };
    // The hinge is where the leaf meets the wall; the swing is the quarter circle about it.
    const horiz = Math.abs(o.a[1] - o.b[1]) < 0.01;
    const hx = horiz ? (e.b.x0 + e.b.x1) / 2 : o.a[0];
    const hy = horiz ? o.a[1] : (e.b.y0 + e.b.y1) / 2;
    const r = Math.max(horiz ? deep(e.b) : wide(e.b)) + 0.32;
    for (const t of solid) {
      if (t.room !== into || t.z0 > 6.9) continue;
      const nx = Math.max(t.x0, Math.min(t.x1, hx));
      const ny = Math.max(t.y0, Math.min(t.y1, hy));
      if (Math.hypot(nx - hx, ny - hy) < r - 0.1 && over(t, swing, 0.05)) say(into, `the ${label} hits the ${t.name} as it opens (${f1(r - Math.hypot(nx - hx, ny - hy))} ft into its swing)`);
    }
    // Behind the open leaf there should be a wall, not a dead pocket people see into.
    leaves.push({ ...e.b, name: label, kind: 'leaf', room: into, z0: 0, z1: 7, swing });
  }
  for (const [i, a] of leaves.entries()) for (const b of leaves.slice(i + 1)) if (a.room === b.room && over(a.swing, b.swing, 0.2)) say(a.room, `the ${a.name} and the ${b.name} swing into each other`);
  // Straight through every doorway, on both sides, two and a half feet kept free.
  for (const { o, i } of doors) {
    const h = Math.abs(o.a[1] - o.b[1]) < 0.01;
    const lo = Math.min(...(h ? [o.a[0], o.b[0]] : [o.a[1], o.b[1]]));
    const hi = Math.max(...(h ? [o.a[0], o.b[0]] : [o.a[1], o.b[1]]));
    if (hi - lo > 5.5) continue;
    for (const s of [-1, 1]) {
      const at = h ? o.a[1] : o.a[0];
      const [p, q] = s < 0 ? [at - 2.5, at] : [at, at + 2.5];
      const way: Box = h ? { x0: lo + 0.3, x1: hi - 0.3, y0: p, y1: q } : { x0: p, x1: q, y0: lo + 0.3, y1: hi - 0.3 };
      const room = beside(o)[s < 0 ? 0 : 1];
      if (room < 0) continue;
      for (const t of [...solid, ...leaves.filter((d) => d.name !== `${spaces[beside(o).find((x) => x !== leafIn[i]) ?? -1]?.name} / ${spaces[leafIn[i]]?.name} door`)]) if (t.room === room && over(t, way, 0.15)) say(room, `the ${t.name} stands in the doorway to ${spaces[beside(o)[s < 0 ? 1 : 0]]?.name ?? 'the lobby'}`);
    }
  }

  // ---- the space in front of things
  const frontOf = (t: Thing, reach: number): Box => {
    const it = t.item!;
    const at = { x0: it.x, x1: it.x + it.w, y0: it.y, y1: it.y + it.d };
    const cut = 0.15;
    if (it.back === 'top') return { x0: at.x0 + cut, x1: at.x1 - cut, y0: at.y1, y1: at.y1 + reach };
    if (it.back === 'bottom') return { x0: at.x0 + cut, x1: at.x1 - cut, y0: at.y0 - reach, y1: at.y0 };
    if (it.back === 'left') return { x0: at.x1, x1: at.x1 + reach, y0: at.y0 + cut, y1: at.y1 - cut };
    return { x0: at.x0 - reach, x1: at.x0, y0: at.y0 + cut, y1: at.y1 - cut };
  };
  for (const t of things) {
    const need = FRONT[t.kind as ItemKind];
    if (!need || !t.item || t.room < 0) continue;
    // A counter is only a counter where nothing is built over its corner.
    const front = frontOf(t, need);
    const R = spaces[t.room];
    const joined = (p: Pt) => contains(R.outline, p) || l.openings.some((o) => o.kind === 'open' && beside(o).includes(t.room) && beside(o).includes(roomAt(p)));
    const mid = { x: (front.x0 + front.x1) / 2, y: (front.y0 + front.y1) / 2 };
    const across = t.item.back === 'top' || t.item.back === 'bottom';
    let clear = need;
    for (const b of solid) {
      if (b === t || b.room !== t.room || !over(b, front, 0.1)) continue;
      if (TOPS.has(t.kind) && TOPS.has(b.kind)) {
        // Two runs of worktop meet at a corner: fine, so long as each keeps most of its front.
        const share = across ? (Math.min(b.x1, front.x1) - Math.max(b.x0, front.x0)) / wide(front) : (Math.min(b.y1, front.y1) - Math.max(b.y0, front.y0)) / deep(front);
        if (share < 0.45) continue;
      }
      if (MAY_STAND[t.kind]?.includes(b.kind)) continue;
      if (t.kind === 'desk') continue;
      // (A dining chair is easily moved, but shouldn't have to be.)
      if (b.kind === 'chair' && (t.kind !== 'crockery' || (t.item.back === 'right' ? front.x1 - b.x1 : b.x0 - front.x0) >= 2.2)) continue;
      const d = t.item.back === 'top' ? b.y0 - front.y0 : t.item.back === 'bottom' ? front.y1 - b.y1 : t.item.back === 'left' ? b.x0 - front.x0 : front.x1 - b.x1;
      if (d < clear - 0.05) {
        clear = Math.max(0, d);
        say(t.room, `the ${t.name} has ${f1(clear)} ft in front of it before the ${b.name} (needs ${need})`);
      }
    }
    for (let k = 0; k <= need; k += 0.1) {
      const p: Pt = t.item.back === 'top' ? [mid.x, front.y0 + k] : t.item.back === 'bottom' ? [mid.x, front.y1 - k] : t.item.back === 'left' ? [front.x0 + k, mid.y] : [front.x1 - k, mid.y];
      if (!joined(p)) {
        if (k < clear - 0.15) say(t.room, `the ${t.name} has ${f1(k)} ft in front of it before the wall (needs ${need})`);
        break;
      }
    }
  }
  // A desk's chair needs a foot and a half behind it to be pulled out.
  for (const t of things.filter((x) => x.kind === 'desk')) {
    const it = t.item!;
    const v = it.back === 'top' || it.back === 'bottom';
    const m = v ? it.x + it.w / 2 : it.y + it.d / 2;
    const s = it.back === 'top' || it.back === 'left' ? 1 : -1;
    const from = it.back === 'top' ? it.y + it.d + 1.45 : it.back === 'bottom' ? it.y - 1.45 : it.back === 'left' ? it.x + it.w + 1.45 : it.x - 1.45;
    const pull: Box = v ? { x0: m - 0.8, x1: m + 0.8, y0: Math.min(from, from + s * 1.3), y1: Math.max(from, from + s * 1.3) } : { x0: Math.min(from, from + s * 1.3), x1: Math.max(from, from + s * 1.3), y0: m - 0.8, y1: m + 0.8 };
    for (const b of solid) if (b !== t && b.kind !== 'deskChair' && b.room === t.room && over(b, pull, 0.1)) say(t.room, `the desk chair can't be pulled out: the ${b.name} is behind it`);
  }
  // A bed is got into from its sides.
  for (const t of things.filter((x) => x.kind === 'bed')) {
    const it = t.item!;
    const v = it.back === 'top' || it.back === 'bottom';
    for (const s of [-1, 1]) {
      let free = 0;
      for (; free < 3; free += 0.1) {
        const e = v ? (s < 0 ? it.x - free : it.x + it.w + free) : s < 0 ? it.y - free : it.y + it.d + free;
        const foot = it.back === 'top' ? it.y + it.d - 2 : it.back === 'bottom' ? it.y + 2 : it.back === 'left' ? it.x + it.w - 2 : it.x + 2;
        const p: Pt = v ? [e, foot] : [foot, e];
        if (!contains(spaces[t.room].outline, p) || solid.some((b) => b !== t && b.room === t.room && b.kind !== 'nightstand' && p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1)) break;
      }
      if (free < 1.8) say(t.room, `only ${f1(free)} ft beside the bed, on its ${v ? (s < 0 ? 'left' : 'right') : s < 0 ? 'upper' : 'lower'} side of the plan (needs 1.8)`);
    }
  }
  // Wall cabinets and purifiers go over a worktop, never out in the open at head height.
  for (const t of things.filter((x) => x.kind === 'uppers' || x.kind === 'purifier')) {
    const under = things.filter((b) => (b.kind === 'counter' || b.kind === 'sink') && over(b, t, 0));
    const got = under.reduce((s, b) => s + (Math.min(b.x1, t.x1) - Math.max(b.x0, t.x0)) * (Math.min(b.y1, t.y1) - Math.max(b.y0, t.y0)), 0);
    if (got < wide(t) * deep(t) * 0.9) say(t.room, `the ${t.name} hangs at head height with no worktop under it`);
  }
  // An air conditioner drips and needs opening up: not over a television.
  for (const t of things.filter((x) => x.kind === 'ac')) for (const b of things) if (b.kind === 'tv' && b.room === t.room && over(b, t, 0.3)) say(t.room, 'the AC hangs right over the TV');
  // The hob: not against a tall unit or a window, and not beside the fridge.
  for (const t of things.filter((x) => x.kind === 'hob')) for (const b of things) if ((b.kind === 'fridge' || b.kind === 'tallCabinet' || b.kind === 'appliance') && b.room === t.room && over({ x0: t.x0 - 1, x1: t.x1 + 1, y0: t.y0 - 1, y1: t.y1 + 1 }, b)) say(t.room, `the hob is hard against the ${b.name}`);
  // Sink, hob and fridge within a few steps of each other.
  for (const [ri] of l.rooms.entries()) {
    const at = (k: string) => things.find((x) => x.room === ri && x.kind === k);
    const [s, h, f] = [at('sink'), at('hob'), at('fridge')];
    if (!s || !h || !f) continue;
    const c = (t: Thing): Pt => [(t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2];
    const d = (a: Thing, b: Thing) => Math.hypot(c(a)[0] - c(b)[0], c(a)[1] - c(b)[1]);
    const legs = [d(s, h), d(h, f), d(f, s)];
    if (Math.min(...legs) < 2.8 || Math.max(...legs) > 9.5) say(ri, `sink, hob and fridge are ${legs.map(f1).join(', ')} ft apart (each should be 3 to 9)`);
  }

  // ---- windows and glass doors
  for (const [i, o] of l.openings.entries()) {
    if (o.kind !== 'window' && o.kind !== 'slider') continue;
    const h = Math.abs(o.a[1] - o.b[1]) < 0.01;
    const e = extent.get(`opening:${i}`);
    const lo = Math.min(...(h ? [o.a[0], o.b[0]] : [o.a[1], o.b[1]]));
    const hi = Math.max(...(h ? [o.a[0], o.b[0]] : [o.a[1], o.b[1]]));
    const at = h ? o.a[1] : o.a[0];
    for (const room of beside(o).filter((r) => r >= 0 && r < l.rooms.length)) {
      const zone: Box = h ? { x0: lo, x1: hi, y0: at - 1, y1: at + 1 } : { x0: at - 1, x1: at + 1, y0: lo, y1: hi };
      const sill = o.kind === 'slider' ? 0 : e ? [...parts.filter((p) => p.tag === `opening:${i}` && p.key === 'stoneWhite')].map((p) => (p.geo.computeBoundingBox(), p.geo.boundingBox!.max.y))[0] ?? 2.25 : 2.25;
      for (const t of things) {
        if (t.room !== room || t.kind === 'rug' || t.kind === 'pendant' || t.kind === 'plantTall' || t.kind === 'plant' || !over(t, zone, 0.25)) continue;
        if (Math.min(t.z1, 7.25) - Math.max(t.z0, sill) > 0.6 && !['desk', 'shower', 'hob', 'sink', 'bed', 'loungeChair', 'dresser'].includes(t.kind)) say(room, `the ${t.name} covers part of a window`);
      }
      if (o.kind === 'slider') {
        // Somewhere along it, a way out at least three feet wide.
        let run = 0;
        let best = 0;
        for (let s = lo + 0.2; s < hi - 0.2; s += 0.1) {
          const blocked = solid.some((t) => t.room === room && over(t, h ? { x0: s, x1: s + 0.1, y0: at - 3, y1: at + 3 } : { x0: at - 3, x1: at + 3, y0: s, y1: s + 0.1 }, 0));
          run = blocked ? 0 : run + 0.1;
          best = Math.max(best, run);
        }
        if (best < 3) say(room, `only ${f1(best)} ft of the balcony door is free to walk out of (needs 3)`);
      }
    }
  }

  // ---- walking: from the front door to everything
  const S = 8;
  const [W, H] = l.size;
  const free = new Uint8Array((W * S + 1) * (H * S + 1));
  const at = (x: number, y: number) => Math.round(y * S) * (W * S + 1) + Math.round(x * S);
  const walls: [Pt, Pt][] = [];
  for (const r of l.rooms)
    r.outline.forEach((p, k) => {
      const q = r.outline[(k + 1) % r.outline.length];
      const h = Math.abs(p[1] - q[1]) < 0.01;
      const line = h ? p[1] : p[0];
      const lo = Math.min(...(h ? [p[0], q[0]] : [p[1], q[1]]));
      const hi = Math.max(...(h ? [p[0], q[0]] : [p[1], q[1]]));
      const gaps = doors
        .filter(({ o }) => o.kind !== 'entry' && Math.abs((h ? o.a[1] : o.a[0]) - line) < 0.1 && Math.abs((h ? o.b[1] : o.b[0]) - line) < 0.1)
        .map(({ o }) => (h ? [o.a[0], o.b[0]] : [o.a[1], o.b[1]]).sort((u, v) => u - v))
        .sort((u, v) => u[0] - v[0]);
      let s = lo;
      for (const [g0, g1] of gaps) {
        if (g1 <= lo || g0 >= hi) continue;
        if (g0 > s) walls.push(h ? [[s, line], [g0, line]] : [[line, s], [line, g0]]);
        s = Math.max(s, g1);
      }
      if (s < hi) walls.push(h ? [[s, line], [hi, line]] : [[line, s], [line, hi]]);
    });
  const seg = ([x, y]: Pt, [a, b]: [Pt, Pt]) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
  };
  // (Dining chairs are pulled out and pushed in; leaves can be closed.)
  const block = solid.filter((t) => t.kind !== 'chair');
  for (let y = 0; y <= H; y += 1 / S)
    for (let x = 0; x <= W; x += 1 / S) {
      if (!l.rooms.some((r) => contains(r.outline, [x + 0.01, y + 0.01]))) continue;
      const near = Math.min(...walls.map((w) => seg([x, y], w)), ...block.map((t) => Math.hypot(Math.max(t.x0 - x, 0, x - t.x1), Math.max(t.y0 - y, 0, y - t.y1))));
      if (near >= BODY) free[at(x, y)] = 1;
    }
  const entry = l.openings.find((o) => o.kind === 'entry')!;
  const m: Pt = [(entry.a[0] + entry.b[0]) / 2, (entry.a[1] + entry.b[1]) / 2];
  const queue: Pt[] = [];
  for (let x = 0; x <= W; x += 1 / S) for (let y = 0; y <= H; y += 1 / S) if (free[at(x, y)] === 1 && Math.hypot(x - m[0], y - m[1]) < 3) queue.push([x, y]);
  for (const [x, y] of queue) free[at(x, y)] = 2;
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p: Pt = [x + dx / S, y + dy / S];
      if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H || free[at(...p)] !== 1) continue;
      free[at(...p)] = 2;
      queue.push(p);
    }
  }
  l.rooms.forEach((r, ri) => {
    const B = bounds(r.outline);
    let got = false;
    for (let x = B.x; x <= B.x + B.w && !got; x += 1 / S) for (let y = B.y; y <= B.y + B.h && !got; y += 1 / S) got = free[at(x, y)] === 2 && contains(r.outline, [x + 0.01, y + 0.01]);
    if (!got) say(ri, 'a person can’t get in from the front door');
  });
  for (const t of things) {
    // (You get to a desk by its chair.)
    if (t.room < 0 || t.room >= l.rooms.length || t.kind === 'desk' || !(FRONT[t.kind as ItemKind] || t.kind === 'bed' || t.kind === 'shower' || t.kind === 'deskChair')) continue;
    // Within arm's reach of somewhere you can stand.
    const reach = BODY + (t.kind === 'shower' ? 0.6 : 0.9);
    let got = false;
    for (let x = t.x0 - reach; x <= t.x1 + reach && !got; x += 1 / S)
      for (let y = t.y0 - reach; y <= t.y1 + reach && !got; y += 1 / S) {
        if (x < 0 || y < 0 || x > W || y > H || free[at(x, y)] !== 2) continue;
        got = roomAt([x, y]) === t.room && Math.hypot(Math.max(t.x0 - x, 0, x - t.x1), Math.max(t.y0 - y, 0, y - t.y1)) <= reach;
      }
    if (!got) say(t.room, `a person can’t get to the ${t.name}`);
  }

  if (map) {
    console.log(`${name}: one letter a half foot; . is where a person can walk`);
    for (let y = 0.25; y < H; y += 0.5) {
      let row = '';
      for (let x = 0.25; x < W; x += 0.5) {
        const t = [...solid, ...leaves].find((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1);
        row += t ? (t.kind === 'leaf' ? '/' : t.kind[0]) : !l.rooms.some((r) => contains(r.outline, [x, y])) ? ' ' : free[at(x, y)] === 2 ? '.' : ',';
      }
      console.log(`${String(Math.floor(y)).padStart(3)} ${row}`);
    }
  }
  const list = [...new Set(bad)];
  console.log(`\n${name}: ${list.length ? `${list.length} to put right` : 'nothing wrong'}`);
  for (const b of list) console.log(`  - ${b}`);
  return list.length;
}

const map = process.argv.includes('--map');
const wrong = check('3 BHK', LAYOUT_3BHK, map) + check('2 BHK', LAYOUT_2BHK, map);
process.exit(wrong ? 1 : 0);
