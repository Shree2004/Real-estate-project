import { bounds, contains, innerPoint, outlineSide, type LayoutRoom, type Opening, type Pt, type Side, type UnitLayout } from '@re/shared';

/**
 * S4 — standing inside a home. Each room is a 360° photo (an equirectangular
 * panorama), turned so the photo's window or door lines up with the room's
 * real window or door in the traced layout. Arrows on the floor lead through
 * the real doorways to the next rooms.
 *
 * The photos here are free sample interiors (Poly Haven, CC0) shared by room
 * type; a client's own renders, one per room, drop in the same way.
 */

export interface Pano {
  src: string;
  /** A small copy that shows at once while the sharp one loads. */
  small: string;
  /** Where the photo's main window (view) and door are, as 0–1 across the image. */
  view?: number;
  door: number;
}

const pano = (id: string, door: number, view?: number): Pano => ({ src: `/pano/${id}.jpg`, small: `/pano/${id}-s.jpg`, door, view });

export const PANOS = {
  living: pano('living', 0.1, 0.47),
  masterBed: pano('master-bed', 0.99, 0.62),
  bedroom: pano('bedroom', 0.13, 0.6),
  kitchen: pano('kitchen', 0.92, 0.41),
  bath: pano('bath', 0.56),
  masterBath: pano('master-bath', 0.83, 0.57),
  foyer: pano('foyer', 0.52, 0.68),
  study: pano('study', 0.59, 0.2),
} satisfies Record<string, Pano>;

export function panoFor(room: LayoutRoom): Pano {
  const master = /master/i.test(room.name);
  switch (room.kind) {
    case 'bedroom':
      return master ? PANOS.masterBed : PANOS.bedroom;
    case 'bath':
      return master ? PANOS.masterBath : PANOS.bath;
    case 'kitchen':
      return PANOS.kitchen;
    case 'living':
      return PANOS.living;
    case 'study':
      return PANOS.study;
    default:
      return PANOS.foyer;
  }
}

// ---------------------------------------------------------------- addresses

/** URL names for the rooms you can stand in ("master-bed", "bath-2"). */
export function roomSlugs(layout: UnitLayout): string[] {
  const seen = new Map<string, number>();
  return layout.rooms.map((r) => {
    const base = r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'room';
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

/** Where to stand in a room. */
export const standAt = (room: LayoutRoom): Pt => innerPoint(room.outline);

const mid = (o: Opening): Pt => [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
const width = (o: Opening) => Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]);

/** The rooms (index into rooms then outdoor) on each side of an opening; −1 for outside the home. */
function sidesOf(layout: UnitLayout, o: Opening): [number, number] {
  const all = [...layout.rooms, ...layout.outdoor];
  const [mx, my] = mid(o);
  const len = width(o) || 1;
  const nx = -(o.b[1] - o.a[1]) / len;
  const ny = (o.b[0] - o.a[0]) / len;
  const at = (k: number): number => all.findIndex((r) => contains(r.outline, [mx + nx * k, my + ny * k]));
  return [at(0.9), at(-0.9)];
}

export interface Exit {
  /** Index into rooms then outdoor spaces. */
  to: number;
  kind: Opening['kind'];
  /** Compass bearing from where you stand to the doorway. */
  yaw: number;
  label: string;
}

/** Doorways out of a room: one per neighbouring room, nearest doorway first. */
export function exitsOf(layout: UnitLayout, index: number): Exit[] {
  const all = [...layout.rooms, ...layout.outdoor];
  const here = standAt(all[index]);
  const best = new Map<number, { o: Opening; d: number }>();
  for (const o of layout.openings) {
    if (o.kind === 'window' || o.kind === 'entry') continue;
    const [a, b] = sidesOf(layout, o);
    const other = a === index ? b : b === index ? a : -2;
    if (other < 0) continue;
    const m = mid(o);
    const d = Math.hypot(m[0] - here[0], m[1] - here[1]);
    const prev = best.get(other);
    if (!prev || d < prev.d) best.set(other, { o, d });
  }
  const exits = [...best.entries()].map(([to, { o }]) => ({
    to,
    kind: o.kind,
    yaw: bearing(here, mid(o)),
    label: all[to].kind === 'outdoor' ? `Step onto ${all[to].name.toLowerCase()}` : all[to].name,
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

export interface ViewOut {
  yaw: number;
  side: Side;
}

/** The windows of a room, one per side of the building they look out on. */
export function viewsOf(layout: UnitLayout, index: number): ViewOut[] {
  const room = layout.rooms[index];
  if (!room) return [];
  const here = standAt(room);
  const b = bounds(room.outline);
  const out = new Map<Side, { yaw: number; w: number }>();
  for (const o of layout.openings) {
    if (o.kind !== 'window' && o.kind !== 'slider') continue;
    const side = outlineSide(layout, o.a, o.b);
    const [mx, my] = mid(o);
    const touches = mx >= b.x - 0.5 && mx <= b.x + b.w + 0.5 && my >= b.y - 0.5 && my <= b.y + b.h + 0.5;
    if (!side || !touches) continue;
    // The window must be on this room's own wall, not a neighbour's.
    const [s1, s2] = sidesOf(layout, o);
    if (s1 !== index && s2 !== index) continue;
    const w = width(o);
    if ((out.get(side)?.w ?? 0) < w) out.set(side, { yaw: bearing(here, [mx, my]), w });
  }
  return [...out.entries()].map(([side, { yaw }]) => ({ side, yaw }));
}

export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** The direction of a point on the photo (0–1 across it) before the photo is turned. */
export const photoYaw = (u: number) => 2 * Math.PI * (u - 0.75);

/**
 * How far to turn a room's photo so it lines up with the room: its window
 * with the room's widest window or balcony door, else its door with the
 * room's main door (the front door, for the foyer).
 */
export function photoTurn(layout: UnitLayout, index: number): { turn: number; facing: number } {
  const room = layout.rooms[index];
  const p = panoFor(room);
  const here = standAt(room);
  const touching = layout.openings
    .map((o) => ({ o, s: sidesOf(layout, o) }))
    .filter(({ s }) => s[0] === index || s[1] === index);
  const entry = layout.openings.find((o) => o.kind === 'entry' && contains(room.outline, nudgeIn(o, room)));
  const glass = touching.filter(({ o }) => o.kind === 'slider' || o.kind === 'window').sort((a, b) => Number(b.o.kind === 'slider') - Number(a.o.kind === 'slider') || width(b.o) - width(a.o))[0]?.o;
  const doors = touching.filter(({ o }) => o.kind === 'door' || o.kind === 'open');
  const other = (s: [number, number]) => (s[0] === index ? s[1] : s[0]);
  const door =
    doors.sort((a, b) => Number(layout.rooms[other(a.s)]?.kind === 'bath') - Number(layout.rooms[other(b.s)]?.kind === 'bath') || width(b.o) - width(a.o))[0]?.o;

  let target: { at: Pt; u: number } | null = null;
  if (room.kind === 'foyer' && entry) target = { at: mid(entry), u: p.door };
  else if (glass && p.view !== undefined) target = { at: mid(glass), u: p.view };
  else if (door) target = { at: mid(door), u: p.door };
  else if (entry) target = { at: mid(entry), u: p.door };
  if (!target) return { turn: 0, facing: 0 };
  const yaw = bearing(here, target.at);
  // Look at the view when there is one, else into the room away from the door.
  const facing = glass ? bearing(here, mid(glass)) : yaw + Math.PI;
  return { turn: photoYaw(target.u) - yaw, facing };
}

/** The entry opening lies on the home's outline; step a little inside to find its room. */
function nudgeIn(o: Opening, room: LayoutRoom): Pt {
  const [mx, my] = mid(o);
  const len = width(o) || 1;
  const nx = -(o.b[1] - o.a[1]) / len;
  const ny = (o.b[0] - o.a[0]) / len;
  const p: Pt = [mx + nx * 0.9, my + ny * 0.9];
  return contains(room.outline, p) ? p : [mx - nx * 0.9, my - ny * 0.9];
}

// ---------------------------------------------------------------- light

export const LIGHTS = ['Morning', 'Day', 'Sunset', 'Night'] as const;

/** 0 morning (8:00) · 1 day (13:00) · 2 sunset (18:00) · 3 night (21:00), and in between. */
export function clockOf(t: number): string {
  const stops = [8, 13, 18, 21];
  const i = Math.min(2, Math.floor(t));
  const h = stops[i] + (stops[i + 1] - stops[i]) * (t - i);
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(hh + (mm === 60 ? 1 : 0)).padStart(2, '0')}:${String(mm === 60 ? 0 : mm).padStart(2, '0')}`;
}
