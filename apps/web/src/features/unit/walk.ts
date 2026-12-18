import { bounds, contains, innerPoint, outlineSide, type LayoutRoom, type Opening, type Pt, type Side, type UnitLayout } from '@re/shared';

/**
 * S4 — standing inside a home. Each room is a 360° photo (an equirectangular
 * panorama), turned so the photo's window or door lines up with the room's
 * real window or door in the traced layout. Arrows on the floor lead through
 * the real doorways to the next rooms.
 *
 * The photo is a layer: its window glass is cut out, and through it you see
 * the real view for the floor you are on (see outlook.ts). One sample-flat
 * photo serves every floor; only the view behind the glass changes.
 *
 * The photos here are free sample interiors (Poly Haven, CC0) shared by room
 * type; photos of the builder's sample flat drop in the same way.
 */

/** Times of day a photo can be taken at, in slider order. */
export const STOPS = ['morning', 'day', 'sunset', 'night'] as const;
export type Stop = (typeof STOPS)[number];

/** One photo, with a small copy that shows at once while the sharp one loads. */
export interface Shot {
  src: string;
  small: string;
}

/**
 * A window's glass, as points 0–1 across and down the photo; `clear` below 1
 * for sheer curtains or blinds. With `outside`, it is not cut: what shows
 * through it (the flat's own balcony, below its railing) stays, toned as
 * outdoors for the time of day.
 */
export interface Glass {
  pts: [number, number][];
  clear?: number;
  outside?: boolean;
  /** A railing in front of the view: drawn as frosted glass over it, so the photo's old scenery doesn't show through the bars. */
  rail?: boolean;
}

export interface Pano {
  /** The same spot shot at different times; `day` always. Missing times are toned from the nearest. */
  shots: { day: Shot } & Partial<Record<Stop, Shot>>;
  /** Where the photo's main window (view) and door are, as 0–1 across the image. */
  view?: number;
  door: number;
  /** Window glass to cut out, for the floor's own view behind it. */
  windows?: Glass[];
}

export const shot = (path: string): Shot => ({ src: `/pano/${path}.jpg`, small: `/pano/${path}-s.jpg` });

/** Glass outline from pixel points on the 1024×512 preview. */
const glass = (clear: number, ...px: [number, number][]): Glass => ({ pts: px.map(([x, y]) => [x / 1024, y / 512]), clear });
/** The flat's own balcony seen through the glass, below the cut. */
const beyond = (...px: [number, number][]): Glass => ({ ...glass(1, ...px), outside: true });
/** The railing between the cut glass and the balcony floor. */
const rail = (...px: [number, number][]): Glass => ({ ...glass(1, ...px), rail: true });

const pano = (id: string, door: number, view?: number, windows?: Glass[]): Pano => ({ shots: { day: shot(id) }, door, view, windows });

export const PANOS = {
  // Glass doors onto a balcony are cut down to the top of its railing: the flat's own balcony stays.
  living: pano('living', 0.1, 0.47, [
    glass(1, [369, 197], [384, 192], [384, 261], [369, 261]),
    glass(1, [388, 180], [404, 172], [420, 167], [420, 261], [388, 261]),
    glass(1, [434, 150], [475, 141], [515, 136], [515, 261], [434, 261]),
    glass(1, [545, 137], [588, 135], [630, 138], [630, 154], [545, 154]),
    glass(1, [545, 171], [630, 171], [630, 219], [545, 219]),
    glass(1, [545, 238], [630, 238], [630, 261], [545, 261]),
    glass(1, [246, 206], [284, 203], [322, 201], [322, 300], [246, 300]),
    rail([369, 261], [384, 261], [384, 327], [369, 323]),
    rail([388, 261], [420, 261], [420, 330], [388, 328]),
    rail([434, 261], [515, 261], [515, 334], [434, 332]),
    rail([545, 261], [630, 261], [630, 289], [545, 289]),
    rail([545, 311], [630, 311], [630, 345], [545, 345]),
    beyond([369, 323], [384, 327], [384, 335], [369, 322]),
    beyond([388, 328], [420, 330], [420, 362], [388, 345]),
    beyond([434, 332], [515, 334], [515, 393], [434, 386]),
    beyond([545, 345], [630, 345], [630, 392], [545, 393]),
  ]),
  masterBed: pano('master-bed', 0.99, 0.62, [glass(1, [584, 234], [640, 233], [697, 236], [697, 279], [584, 279]), rail([584, 279], [697, 279], [697, 300], [584, 303]), beyond([584, 303], [697, 300], [697, 330], [584, 333])]),
  bedroom: pano('bedroom', 0.13, 0.6, [
    glass(0.45, [526, 152], [580, 146], [640, 150], [640, 362], [526, 366]),
    glass(0.45, [660, 156], [712, 162], [712, 350], [660, 356]),
  ]),
  kitchen: pano('kitchen', 0.92, 0.41, [
    glass(1, [377, 186], [420, 176], [462, 173], [462, 290], [377, 290]),
    beyond([377, 290], [462, 290], [462, 305], [377, 302]),
    glass(0.3, [566, 170], [640, 166], [711, 170], [711, 233], [566, 233]),
  ]),
  bath: pano('bath', 0.56),
  masterBath: pano('master-bath', 0.83, 0.57, [glass(1, [531, 214], [580, 212], [628, 216], [628, 263], [531, 266])]),
  foyer: pano('foyer', 0.52, 0.68, [
    glass(1, [464, 224], [489, 223], [489, 291], [464, 291]),
    glass(1, [590, 223], [615, 224], [615, 291], [590, 291]),
    glass(1, [671, 210], [700, 207], [729, 206], [729, 306], [671, 300]),
    glass(1, [44, 233], [84, 233], [84, 268], [44, 268]),
  ]),
  study: pano('study', 0.59, 0.2, [
    glass(1, [8, 208], [56, 204], [104, 201], [104, 278], [8, 282]),
    glass(1, [136, 199], [180, 201], [224, 205], [224, 282], [136, 280]),
    glass(1, [293, 207], [336, 204], [378, 203], [378, 302], [293, 302]),
    glass(1, [388, 203], [418, 205], [418, 300], [388, 302]),
    glass(1, [826, 206], [895, 202], [964, 208], [964, 302], [826, 306]),
  ]),
} satisfies Record<string, Pano>;

/** The photo for a room; null for a balcony or terrace with no photo yet (it is built in 3D instead). */
export function panoFor(room: LayoutRoom): Pano | null {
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
    case 'outdoor':
      return null;
    default:
      return PANOS.foyer;
  }
}

/** Rooms then balconies and terraces: every place you can stand. */
export const spacesOf = (layout: UnitLayout): LayoutRoom[] => [...layout.rooms, ...layout.outdoor];

// ---------------------------------------------------------------- addresses

/** URL names for the places you can stand ("master-bed", "bath-2", "balcony"), rooms first. */
export function roomSlugs(layout: UnitLayout): string[] {
  const seen = new Map<string, number>();
  return spacesOf(layout).map((r) => {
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

/**
 * Where to stand in a room. On a balcony, just outside the door with the
 * deck and railing ahead of you, the way you'd step out onto one.
 */
export function standAt(room: LayoutRoom, layout?: UnitLayout): Pt {
  if (room.kind !== 'outdoor' || !layout) return innerPoint(room.outline);
  const B = bounds(room.outline);
  const [W, H] = layout.size;
  const near = 0.6;
  const back = Math.min(1.3, Math.min(B.w, B.h) / 2);
  if (B.y + B.h <= near) return [B.x + B.w / 2, B.y + B.h - back];
  if (B.y >= H - near) return [B.x + B.w / 2, B.y + back];
  if (B.x + B.w <= near) return [B.x + B.w - back, B.y + B.h / 2];
  if (B.x >= W - near) return [B.x + back, B.y + B.h / 2];
  return innerPoint(room.outline);
}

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
  const here = standAt(all[index], layout);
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
  const room = spacesOf(layout)[index];
  if (!room) return [];
  const here = standAt(room, layout);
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
  const room = spacesOf(layout)[index];
  const p = panoFor(room) ?? PANOS.living;
  const here = standAt(room, layout);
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
  if (room.kind === 'outdoor') {
    // On a balcony: face out, away from the home.
    const out = glass ?? door;
    const yaw = out ? bearing(mid(out), here) : 0;
    return { turn: 0, facing: yaw };
  }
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

/** Which way the home looks out: from its living room through its main glass. */
export function homeFacing(layout: UnitLayout): number {
  const i = layout.rooms.findIndex((r) => r.kind === 'living');
  return photoTurn(layout, Math.max(0, i)).facing;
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

/**
 * For a slider position, the two times of day either side of it and how far
 * between them it is, each with the photo to show for that time: its own if
 * there is one, else the nearest that exists (to be toned to the time).
 */
export function blendAt<T>(shots: Partial<Record<Stop, T>> & { day: T }, t: number) {
  const i = Math.max(0, Math.min(2, Math.floor(t)));
  const k = Math.max(0, Math.min(1, t - i));
  const pick = (stop: number) => {
    const order = [stop, ...[1, 2, 3, 0].filter((s) => s !== stop).sort((a, b) => Math.abs(a - stop) - Math.abs(b - stop))];
    for (const s of order) {
      const x = shots[STOPS[s]];
      if (x) return { shot: x, at: s, own: s === stop };
    }
    return { shot: shots.day, at: 1, own: stop === 1 };
  };
  return { from: { stop: i, ...pick(i) }, to: { stop: i + 1, ...pick(i + 1) }, k };
}

/** 0 morning (8:00) · 1 day (13:00) · 2 sunset (18:00) · 3 night (21:00), and in between. */
export function clockOf(t: number): string {
  const stops = [8, 13, 18, 21];
  const i = Math.min(2, Math.floor(t));
  const h = stops[i] + (stops[i + 1] - stops[i]) * (t - i);
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(hh + (mm === 60 ? 1 : 0)).padStart(2, '0')}:${String(mm === 60 ? 0 : mm).padStart(2, '0')}`;
}
