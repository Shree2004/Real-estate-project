import { rectOutline, type Box, type Item, type ItemKind, type LayoutRoom, type Opening, type PlateLayout, type Pt, type RoomKind, type Side, type UnitLayout } from '../layout';

/**
 * Layouts in feet, from the builder's Tower A typical floor plan (two 3 BHKs and a 2 BHK a
 * floor). Each home type is drawn once; the floor plate places it, mirrored where need be.
 */

const kindOf = (name: string): RoomKind =>
  /Foyer|Hall|Passage/i.test(name)
    ? 'foyer'
    : /Bath|Powder|Toilet/i.test(name)
      ? 'bath'
      : /Kitchen|Utility/i.test(name)
        ? 'kitchen'
        : /Living|Dining/i.test(name)
          ? 'living'
          : /Study/i.test(name)
            ? 'study'
            : /Balcony|Terrace/i.test(name)
              ? 'outdoor'
              : 'bedroom';

type Spec = [name: string, ...shape: [x: number, y: number, w: number, h: number] | [Pt[]]];
const room = ([name, ...shape]: Spec): LayoutRoom => ({
  name,
  kind: kindOf(name),
  outline: shape.length === 1 ? shape[0] : rectOutline(...(shape as [number, number, number, number])),
});

// ---------------------------------------------------------------- from the drawing

/**
 * The typical floor plan gives every room's size but is not drawn to scale, so each room
 * takes its labelled size and keeps its place in the arrangement. Furniture is read off the
 * drawing in its own pixels: where it sits in its room there sets where it sits in the room
 * here (against the same walls), and its size is read at the drawing's own scale, so a bed
 * stays a bed's size whichever way the drawing squeezed its room. A bed keeps its bedside
 * tables beside it and dining chairs stay tucked in at the table.
 *
 * `extra` adds, in feet, the fittings the sample-flat brief puts in each room (wall units,
 * mirrors, lights, the AC, plants) and fittings placed by hand where the drawing is too small
 * to read (the toilets and kitchens).
 */
type Px = [x0: number, y0: number, x1: number, y1: number];
type RoomDef = [name: string, shape: [number, number, number, number] | Pt[], drawn?: Px];
type Extra = [kind: ItemKind, x: number, y: number, w: number, d: number, back?: Side, z?: number, h?: number];

/** The drawing's own scale, near enough, in pixels a foot. */
const PX_FT = 9;
/** Least depth from the wall, in feet, for things the drawing shows too thin. */
const MIN_DEPTH: Partial<Record<ItemKind, number>> = { wardrobe: 2, counter: 2, sink: 2 };
const across = (back: Side) => back === 'top' || back === 'bottom';

function drawn(opts: {
  size: [number, number];
  rooms: RoomDef[];
  outdoor: RoomDef[];
  shafts?: Box[];
  solids?: Box[];
  windows: [Pt, Pt][];
  sliders: [Pt, Pt][];
  doors: [Pt, Pt][];
  open: [Pt, Pt][];
  entry: [Pt, Pt];
  /** [what, room it stands in, where the drawing has it, the side its back is to]. */
  furniture: [ItemKind, string, Px, Side?][];
  extra: Extra[];
}): UnitLayout {
  const all = [...opts.rooms, ...opts.outdoor];
  const ft = (v: number) => Math.round(v * 8) / 8;
  const spec = ([name, shape]: RoomDef): Spec => (shape.length === 4 && typeof shape[0] === 'number' ? [name, ...(shape as [number, number, number, number])] : [name, shape as Pt[]]);
  const boxOf = (where: string) => {
    const r = all.find((x) => x[0] === where);
    if (!r || !r[2] || typeof r[1][0] !== 'number') throw new Error(`No drawn box for ${where}`);
    const [x, y, w, h] = r[1] as [number, number, number, number];
    return { x, y, w, h, px: r[2] };
  };

  // Each item: placed against the same walls as in the drawing, sized at the drawing's scale.
  const placed = opts.furniture.map(([kind, where, [x0, y0, x1, y1], back = 'top']) => {
    const R = boxOf(where);
    const [px0, py0, px1, py1] = R.px;
    const X = (v: number) => R.x + ((v - px0) / (px1 - px0)) * R.w;
    const Y = (v: number) => R.y + ((v - py0) / (py1 - py0)) * R.h;
    let w = (x1 - x0) / PX_FT;
    let d = (y1 - y0) / PX_FT;
    const deep = MIN_DEPTH[kind];
    if (deep) across(back) ? (d = Math.max(d, deep)) : (w = Math.max(w, deep));
    const fit = (lo: number, hi: number, size: number, r0: number, r1: number) => {
      size = Math.min(size, r1 - r0);
      const at = lo - r0 < 1 ? r0 : r1 - hi < 1 ? r1 - size : (lo + hi) / 2 - size / 2;
      return { at: Math.max(r0, Math.min(r1 - size, at)), size };
    };
    const fx = fit(X(x0), X(x1), w, R.x, R.x + R.w);
    const fy = fit(Y(y0), Y(y1), d, R.y, R.y + R.h);
    return { where, R, item: { kind, x: fx.at, y: fy.at, w: fx.size, d: fy.size, back } as Item };
  });

  // Bedside tables against the bed's sides; the bed and its tables kept inside the room together.
  for (const bed of placed.filter((p) => p.item.kind === 'bed')) {
    const b = bed.item;
    const h = across(b.back);
    const lo = (i: Item) => (h ? i.x : i.y);
    const len = (i: Item) => (h ? i.w : i.d);
    const set = (i: Item, v: number) => (h ? (i.x = v) : (i.y = v));
    const group = placed.filter((p) => p.where === bed.where && p.item.kind === 'nightstand' && p.item.back === b.back).map((p) => p.item);
    for (const n of group) {
      set(n, lo(n) + len(n) / 2 < lo(b) + len(b) / 2 ? lo(b) - len(n) - 0.05 : lo(b) + len(b) + 0.05);
      if (b.back === 'top') n.y = b.y;
      if (b.back === 'bottom') n.y = b.y + b.d - n.d;
      if (b.back === 'left') n.x = b.x;
      if (b.back === 'right') n.x = b.x + b.w - n.w;
    }
    const r0 = h ? bed.R.x : bed.R.y;
    const r1 = r0 + (h ? bed.R.w : bed.R.h);
    const ends = [b, ...group];
    const start = Math.min(...ends.map(lo));
    const end = Math.max(...ends.map((i) => lo(i) + len(i)));
    const shift = start < r0 ? r0 - start : end > r1 ? r1 - end : 0;
    for (const i of ends) set(i, lo(i) + shift);
  }

  // Dining chairs tucked in at the table, spread evenly along each side.
  for (const tab of placed.filter((p) => p.item.kind === 'diningTable')) {
    const t = tab.item;
    const chairs = placed.filter((p) => p.where === tab.where && p.item.kind === 'chair').map((p) => p.item);
    for (const side of ['top', 'bottom', 'left', 'right'] as Side[]) {
      const row = chairs.filter((c) => c.back === side);
      row.forEach((c, i) => {
        const tuck = 0.45;
        if (side === 'top') c.y = t.y + tuck - c.d;
        if (side === 'bottom') c.y = t.y + t.d - tuck;
        if (side === 'left') c.x = t.x + tuck - c.w;
        if (side === 'right') c.x = t.x + t.w - tuck;
        const k = (i + 0.5) / row.length;
        if (across(side)) c.x = t.x + t.w * k - c.w / 2;
        else c.y = t.y + t.d * k - c.d / 2;
      });
    }
  }

  const item = (i: Item): Item => ({ ...i, x: ft(i.x), y: ft(i.y), w: ft(i.w), d: ft(i.d) });
  const extra = opts.extra.map(([kind, x, y, w, d, back = 'top', z, h]): Item => ({ kind, x, y, w, d, back, ...(z !== undefined && { z }), ...(h !== undefined && { h }) }));
  const op = (kind: Opening['kind']) => ([a, b]: [Pt, Pt]): Opening => ({ kind, a, b });
  return {
    size: opts.size,
    rooms: opts.rooms.map(spec).map(room),
    outdoor: opts.outdoor.map(spec).map(room),
    openings: [
      op('entry')(opts.entry),
      ...opts.doors.map(op('door')),
      ...opts.open.map(op('open')),
      ...opts.sliders.map(op('slider')),
      ...opts.windows.map(op('window')),
    ],
    walls: { outer: 0.75, inner: 0.45, height: 9.5 },
    solids: opts.solids ?? [],
    shafts: opts.shafts ?? [],
    furniture: [...placed.map((p) => item(p.item)), ...extra],
  };
}

const h = (y: number, x0: number, x1: number): [Pt, Pt] => [
  [x0, y],
  [x1, y],
];
const v = (x: number, y0: number, y1: number): [Pt, Pt] => [
  [x, y0],
  [x, y1],
];

/**
 * 3 BHK (homes 01 and 03): master bedroom and bedroom 2 across the top with toilet 2 and its
 * duct beside them, living room and balcony on the right; the master's toilet, bedroom 3,
 * toilet 3 and the utility below; dining under the living room, kitchen under the dining, and
 * the front door in the right wall, onto the lift lobby.
 */
export const LAYOUT_3BHK = drawn({
  size: [41, 38.5],
  rooms: [
    ['Master bedroom', [0, 0, 12, 15], [525, 152, 632, 302]],
    ['Bedroom 2', [12, 3, 11, 12], [641, 170, 713, 302]],
    ['Toilet 2', [23, 7, 5, 8], [718, 197, 752, 275]],
    ['Living', [28, 5, 13, 16], [765, 190, 868, 330]],
    ['Master toilet', [0, 15, 8, 5], [522, 307, 600, 352]],
    ['Hall', [[8, 15], [28, 15], [28, 21], [31, 21], [31, 30.5], [19, 30.5], [19, 23], [14, 23], [14, 20], [8, 20]]],
    ['Bedroom 3', [2, 20, 12, 11], [550, 357, 648, 468]],
    ['Toilet 3', [14, 23, 5, 8], [655, 395, 700, 470]],
    ['Dining', [31, 21, 10, 9.5], [760, 330, 868, 415]],
    ['Utility', [19, 30.5, 5, 8], [700, 420, 745, 490]],
    ['Kitchen', [24, 30.5, 10, 8], [748, 420, 833, 492]],
    ['Foyer', [34, 30.5, 7, 8]],
  ],
  outdoor: [['Balcony', [29.5, 0, 11.5, 5], [762, 145, 870, 183]]],
  shafts: [{ x: 23, y: 4, w: 5, h: 3 }],
  windows: [h(0, 1, 11), v(0, 1.5, 5.5), h(3, 13, 22), h(7, 24, 27), v(0, 16, 19), v(2, 22, 29), h(31, 3, 13), h(31, 15, 18), h(38.5, 20, 23), h(38.5, 26, 32)],
  sliders: [h(5, 30, 40.5)],
  doors: [h(15, 8.75, 11.75), h(15, 4, 7), h(15, 19, 22), h(15, 23.5, 26.5), h(20, 10, 13), h(23, 15, 18), h(30.5, 19.5, 22.5)],
  // Living, dining and hall are one open space, as drawn: no wall anywhere along the hall's stepped edge.
  open: [v(28, 15, 21), h(21, 28, 31), h(21, 31, 41), v(31, 21, 30.5), h(30.5, 24, 26.5), h(30.5, 34, 41)],
  entry: v(41, 33.5, 37),
  furniture: [
    // Master bedroom
    ['loungeChair', 'Master bedroom', [532, 155, 556, 179], 'left'],
    ['sideTable', 'Master bedroom', [535, 181, 545, 191]],
    ['nightstand', 'Master bedroom', [617, 160, 631, 172], 'right'],
    ['bed', 'Master bedroom', [566, 175, 631, 232], 'right'],
    ['nightstand', 'Master bedroom', [617, 234, 631, 247], 'right'],
    ['wardrobe', 'Master bedroom', [525, 290, 557, 302], 'bottom'],
    // Bedroom 2
    ['nightstand', 'Bedroom 2', [641, 177, 654, 189], 'left'],
    ['bed', 'Bedroom 2', [641, 189, 700, 241], 'left'],
    ['nightstand', 'Bedroom 2', [641, 245, 654, 258], 'left'],
    ['wardrobe', 'Bedroom 2', [641, 290, 695, 302], 'bottom'],
    // Living
    ['rug', 'Living', [792, 211, 850, 291]],
    ['loungeChair', 'Living', [795, 194, 816, 215], 'top'],
    ['loungeChair', 'Living', [821, 194, 842, 215], 'top'],
    ['sideTable', 'Living', [847, 196, 862, 210]],
    ['coffeeTable', 'Living', [810, 230, 826, 267], 'right'],
    ['sofa', 'Living', [842, 215, 866, 284], 'right'],
    ['sideTable', 'Living', [850, 287, 862, 300]],
    ['tv', 'Living', [766, 215, 771, 277], 'left'],
    // Balcony
    ['planter', 'Balcony', [762, 146, 776, 182], 'left'],
    ['planter', 'Balcony', [855, 146, 869, 182], 'right'],
    ['loungeChair', 'Balcony', [777, 151, 794, 171], 'left'],
    ['loungeChair', 'Balcony', [836, 151, 853, 171], 'right'],
    // Dining
    ['diningTable', 'Dining', [775, 344, 802, 391], 'right'],
    ['chair', 'Dining', [780, 336, 797, 344], 'top'],
    ['chair', 'Dining', [780, 391, 797, 400], 'bottom'],
    ['chair', 'Dining', [766, 350, 775, 365], 'left'],
    ['chair', 'Dining', [766, 371, 775, 386], 'left'],
    ['chair', 'Dining', [802, 350, 811, 365], 'right'],
    ['chair', 'Dining', [802, 371, 811, 386], 'right'],
    // Bedroom 3
    ['bed', 'Bedroom 3', [570, 406, 621, 468], 'bottom'],
    ['nightstand', 'Bedroom 3', [556, 454, 569, 468], 'bottom'],
    ['nightstand', 'Bedroom 3', [622, 454, 635, 468], 'bottom'],
    ['wardrobe', 'Bedroom 3', [635, 402, 648, 468], 'right'],
  ],
  extra: [
    // Living: the sofa wall (panel, carved art, pendant, plant), the TV wall's AC, a ceiling fan comes with the room.
    ['panel', 40.8, 7, 0.2, 9.6, 'right', 0, 3.3],
    ['art', 40.85, 9.6, 0.15, 4.4, 'right'],
    ['pendant', 38.9, 16.4, 0.8, 0.8],
    ['plantTall', 39.6, 18.6, 1.3, 1.3],
    ['ac', 28, 9.6, 0.75, 3, 'left'],
    // Hall: slim console with a round mirror on the way to the bedrooms.
    ['console', 13.5, 15, 4, 1.1, 'top'],
    ['mirror', 14.4, 15, 2.2, 0.12, 'top', 3.7, 2.2],
    ['plantTall', 12.2, 15.1, 1.2, 1.2],
    // Dining: fluted walnut crockery unit with the pooja niche; two smoked-glass pendants over the table.
    ['crockery', 39.5, 22.2, 1.5, 7.2, 'right'],
    ['pendant', 33.3, 23.6, 0.9, 0.9, 'top', 5.5],
    ['pendant', 33.3, 26.1, 0.9, 0.9, 'top', 5.5],
    // Foyer: the walnut shoe cabinet by the front door.
    ['shoeCabinet', 35.6, 37.25, 4.8, 1.25, 'bottom'],
    ['plant', 34.15, 37.4, 1.1, 1.1],
    // Master bedroom: carved art over the bed, a pendant each side, dresser and tall mirror, the door wall's shelf, photos and AC.
    ['art', 11.85, 3.5, 0.15, 3.4, 'right', 5.1, 2.1],
    ['pendant', 10.75, 1.05, 0.7, 0.7, 'top', 5.6],
    ['pendant', 10.75, 8.95, 0.7, 0.7, 'top', 5.6],
    ['plantTall', 3.8, 0.25, 1.2, 1.2],
    ['dresser', 0, 9.95, 1.5, 2.9, 'left'],
    ['mirrorTall', 0, 10.55, 0.12, 1.7, 'left'],
    ['sconce', 0, 12.4, 0.4, 0.4, 'left'],
    ['stool', 1.7, 10.9, 1.1, 1.1],
    ['shelf', 7.15, 14.2, 1.5, 0.8, 'bottom'],
    ['photos', 7.15, 14.9, 1.5, 0.1, 'bottom'],
    ['ac', 8.9, 14.25, 2.8, 0.75, 'bottom'],
    ['rug', 3.4, 1, 8.4, 8.8],
    // Bedroom 2: pendant by the bed, study desk under the window, cane armchair, dresser with an arched mirror, AC.
    ['pendant', 12.45, 3.45, 0.7, 0.7, 'top', 5.6],
    ['desk', 19, 3, 3.6, 1.9, 'top'],
    ['plantTall', 21.9, 5.3, 1.1, 1.1],
    ['armchair', 20.6, 8, 2.4, 2.2, 'right'],
    ['dresser', 18.1, 13.65, 0.85, 1.35, 'bottom'],
    ['mirrorArch', 18.1, 14.88, 0.85, 0.12, 'bottom'],
    ['ac', 14, 3, 3, 0.75, 'top'],
    ['rug', 13.2, 4, 7.6, 7],
    // Bedroom 3: wall-mounted study desk with shelves, window seat, cane bench at the bed's foot, oval mirror, pendant, AC.
    ['desk', 2.4, 20, 5.2, 1.8, 'top'],
    ['plant', 8, 20.25, 1, 1],
    ['ac', 2.9, 20, 3, 0.75, 'top'],
    ['windowSeat', 2, 22.4, 1.6, 6.2, 'left'],
    ['bench', 5.6, 22.55, 3.8, 1.2, 'bottom'],
    ['mirrorOval', 13.55, 20.7, 0.4, 1.9, 'right'],
    ['pendant', 10.95, 29.45, 0.7, 0.7, 'top', 5.5],
    ['rug', 4.2, 22.8, 6.9, 7.9],
    // Toilets: shower behind glass, floating vanity with mirror, wall-hung WC.
    ['shower', 23, 7, 5, 3, 'top'],
    ['basin', 23, 10.9, 1.7, 2.1, 'left'],
    ['wc', 26.3, 11.3, 1.7, 1.5, 'right'],
    ['shower', 0, 15, 3, 5, 'left'],
    ['wc', 3.7, 18.3, 1.5, 1.7, 'bottom'],
    ['basin', 5.6, 18.4, 2.2, 1.6, 'bottom'],
    ['shower', 14, 28, 5, 3, 'bottom'],
    ['basin', 17.3, 24.2, 1.7, 2.1, 'right'],
    ['wc', 14, 25.2, 1.7, 1.5, 'left'],
    // Kitchen: cooking counter with the hob and chimney, sink under the window, fridge and tall oven unit opposite, pantry by the way in.
    ['counter', 31.9, 30.5, 2.1, 8, 'right'],
    ['hob', 31.95, 33.1, 2, 2, 'right'],
    ['sink', 26.6, 36.45, 5.3, 2.05, 'bottom'],
    ['fridge', 24, 35.9, 2.4, 2.6, 'left'],
    ['appliance', 24, 33.5, 2, 2.3, 'left'],
    ['uppers', 24, 30.95, 1.2, 2.4, 'left'],
    ['purifier', 24, 31.4, 0.45, 0.9, 'left'],
    ['tallCabinet', 27.2, 30.5, 2, 1.8, 'top'],
    // Utility: washer under a quartz top, small steel sink, tall cabinet, ceiling drying rack.
    ['washer', 19.15, 36.4, 2.1, 2.1, 'bottom'],
    ['sink', 21.4, 36.6, 2.5, 1.9, 'bottom'],
    ['tallCabinet', 19, 32, 1.8, 2.4, 'left'],
    ['rack', 19.9, 33, 3.2, 2.5],
    // Balcony: chai table between the cane chairs, vertical garden on the end wall, brass lantern, jute mat.
    ['roundTable', 34.6, 1.5, 1.4, 1.4],
    ['garden', 29.5, 0.4, 0.4, 4.2, 'left'],
    ['lantern', 35, 2.2, 0.6, 0.6],
    ['rug', 32.2, 1, 5.8, 3.2],
  ],
});

/**
 * 2 BHK (home 02), as the plan draws it below the lift lobby: front door at the top into the
 * dining room, the living room and balcony below it, kitchen and utility to the right, the
 * two toilets and the duct along the top left, and the two bedrooms along the bottom.
 */
export const LAYOUT_2BHK = drawn({
  size: [42.5, 30],
  rooms: [
    ['Toilet', [0, 4, 8, 5], [800, 502, 900, 540]],
    ['Toilet 2', [13, 1, 5, 8], [925, 465, 972, 540]],
    ['Hall', [[8, 4], [13, 4], [13, 9], [18, 9], [18, 0], [23, 0], [23, 11], [12, 11], [12, 9], [8, 9]]],
    ['Dining', [23, 0, 8.5, 9], [995, 470, 1080, 560]],
    ['Living', [23, 9, 11.5, 16], [995, 560, 1087, 673]],
    ['Kitchen', [34.5, 9, 8, 10], [1100, 535, 1160, 625]],
    ['Utility', [34.5, 19, 4.5, 7], [1103, 627, 1157, 673]],
    ['Master bedroom', [0, 9, 12, 14], [800, 545, 897, 690]],
    ['Bedroom 2', [12, 11, 11, 12], [903, 572, 990, 690]],
  ],
  outdoor: [['Balcony', [23, 25, 11, 5], [997, 675, 1100, 713]]],
  shafts: [{ x: 8, y: 1, w: 5, h: 3 }],
  windows: [v(0, 5, 8), v(0, 12, 20), h(23, 1, 11), h(23, 13, 22), v(42.5, 10, 15.8), v(39, 20, 25), h(26, 35, 38.5)],
  sliders: [h(25, 24, 33)],
  doors: [h(9, 9, 12), v(8, 5, 8), h(11, 13, 16), v(18, 5, 8), h(19, 35, 38), v(34.5, 9.5, 12.5)],
  open: [v(23, 0, 9), v(23, 9, 11), h(9, 23, 31.5)],
  entry: h(0, 23.5, 27),
  furniture: [
    // Master bedroom
    ['wardrobe', 'Master bedroom', [800, 545, 850, 557], 'top'],
    ['nightstand', 'Master bedroom', [802, 585, 815, 598], 'left'],
    ['bed', 'Master bedroom', [802, 598, 865, 655], 'left'],
    ['nightstand', 'Master bedroom', [802, 657, 815, 670], 'left'],
    ['wardrobe', 'Master bedroom', [882, 587, 897, 672], 'right'],
    // Bedroom 2
    ['nightstand', 'Bedroom 2', [908, 611, 920, 623], 'left'],
    ['bed', 'Bedroom 2', [908, 623, 967, 673], 'left'],
    ['nightstand', 'Bedroom 2', [908, 675, 920, 687], 'left'],
    // Dining
    ['diningTable', 'Dining', [1007, 522, 1043, 548], 'top'],
    ['chair', 'Dining', [1010, 515, 1022, 522], 'top'],
    ['chair', 'Dining', [1027, 515, 1039, 522], 'top'],
    ['chair', 'Dining', [1010, 548, 1022, 556], 'bottom'],
    ['chair', 'Dining', [1027, 548, 1039, 556], 'bottom'],
    ['chair', 'Dining', [998, 528, 1007, 543], 'left'],
    ['chair', 'Dining', [1043, 528, 1052, 543], 'right'],
    // Living
    ['rug', 'Living', [1018, 592, 1066, 648]],
    ['tv', 'Living', [995, 575, 999, 635], 'left'],
    ['sideTable', 'Living', [1072, 578, 1084, 590]],
    ['sofa', 'Living', [1066, 593, 1087, 647], 'right'],
    ['coffeeTable', 'Living', [1032, 607, 1052, 630], 'right'],
    ['sideTable', 'Living', [1072, 652, 1084, 664]],
    ['loungeChair', 'Living', [1023, 648, 1043, 668], 'bottom'],
    ['loungeChair', 'Living', [1047, 648, 1066, 668], 'bottom'],
    // Balcony
    ['planter', 'Balcony', [998, 676, 1012, 712], 'left'],
    ['planter', 'Balcony', [1085, 676, 1099, 712], 'right'],
    ['loungeChair', 'Balcony', [1013, 682, 1030, 703], 'left'],
    ['loungeChair', 'Balcony', [1067, 682, 1084, 703], 'right'],
  ],
  extra: [
    // Toilets.
    ['shower', 0, 4, 3, 5, 'left'],
    ['basin', 3.9, 4, 2, 1.6, 'top'],
    ['wc', 3.7, 7.3, 1.5, 1.7, 'bottom'],
    ['shower', 13, 1, 5, 3, 'top'],
    ['basin', 13, 4.4, 1.7, 2, 'left'],
    ['wc', 13, 6.8, 1.7, 1.5, 'left'],
    // Master bedroom: pendants by the bed, reading corner by the window, AC over the door, jute rug.
    ['pendant', 0.55, 12.45, 0.7, 0.7, 'top', 5.6],
    ['pendant', 0.55, 20.35, 0.7, 0.7, 'top', 5.6],
    ['loungeChair', 7.6, 20.6, 2.2, 2.3, 'bottom'],
    ['sideTable', 6.5, 21.6, 1, 1],
    ['plantTall', 6, 9.15, 1.1, 1.1],
    ['ac', 9.2, 9, 2.6, 0.75, 'top'],
    ['rug', 1, 12.8, 8, 8.4],
    // Bedroom 2: wardrobe beside the door, study desk under the window, armchair, pendant, AC.
    ['wardrobe', 16.4, 11, 6.6, 2, 'top'],
    ['desk', 19.1, 21.15, 3.6, 1.85, 'bottom'],
    ['plantTall', 21.9, 19.4, 1.1, 1.1],
    ['armchair', 20.7, 15.2, 2.3, 2.2, 'right'],
    ['pendant', 12.4, 14.7, 0.7, 0.7, 'top', 5.6],
    ['ac', 22.25, 15, 0.75, 3, 'right'],
    ['rug', 13, 15.3, 7, 7],
    // Dining: crockery unit with the pooja niche, shoe cabinet by the front door, pendants over the table.
    ['crockery', 30, 1.1, 1.5, 7, 'right'],
    ['shoeCabinet', 27.4, 0, 2.5, 1.25, 'top'],
    ['pendant', 25.1, 6.1, 0.9, 0.9, 'top', 5.5],
    ['pendant', 26.9, 6.1, 0.9, 0.9, 'top', 5.5],
    // Hall: console and round mirror by the entrance.
    ['console', 19, 0, 3.6, 1.1, 'top'],
    ['mirror', 19.7, 0, 2.2, 0.12, 'top', 3.7, 2.2],
    // Living: sofa wall panel and art, pendant, plant by the balcony, AC on the TV wall.
    ['panel', 34.3, 13.8, 0.2, 7.6, 'right', 0, 3.3],
    ['art', 34.35, 15.4, 0.15, 4.2, 'right'],
    ['pendant', 33.3, 21.55, 0.8, 0.8],
    ['plantTall', 33.1, 23.4, 1.3, 1.3],
    ['ac', 23, 13, 0.75, 3, 'left'],
    // Kitchen: cooking counter under the window with the sink, hob and chimney past the window, fridge, oven unit and uppers opposite.
    ['counter', 40.4, 9, 2.1, 10, 'right'],
    ['counter', 37.1, 9, 3.3, 2.1, 'top'],
    ['sink', 40.45, 12.4, 2, 3, 'right'],
    ['hob', 40.45, 16.4, 2, 2.2, 'right'],
    ['uppers', 37.1, 9, 3.3, 1.15, 'top'],
    ['purifier', 37.3, 9, 0.8, 0.45, 'top', 3.3, 1.3],
    ['fridge', 34.5, 12.9, 2.4, 2.6, 'left'],
    ['appliance', 34.5, 15.6, 2, 2.3, 'left'],
    // Utility.
    ['washer', 34.6, 23.85, 2.1, 2.1, 'bottom'],
    ['sink', 36.85, 24.1, 2.1, 1.9, 'bottom'],
    ['tallCabinet', 34.5, 19.9, 1.8, 2.4, 'left'],
    ['rack', 35.4, 21.1, 2.8, 2.4],
    // Balcony.
    ['roundTable', 27.8, 26.6, 1.4, 1.4],
    ['garden', 33.6, 25.4, 0.4, 4.2, 'right'],
    ['lantern', 28.2, 27.2, 0.6, 0.6],
    ['rug', 25.5, 25.8, 6, 3.4],
  ],
});

/**
 * The typical floor as the plan draws it: home 01 on the left, its mirror 03 on the right,
 * the core between them (Staircase A, the fire exit over the fire lift, Staircase B, then
 * lifts 1–3), the 30′ × 9′ lift lobby below the lifts onto both front doors, and home 02
 * below the lobby, its door at the top.
 */
const W3 = LAYOUT_3BHK.size[0];
const CORE = 30;
const LOBBY_Y = 30.75;
export const SLOT_02: Pt = [30.75, LOBBY_Y + 9];
export const PLATE_LAYOUT: PlateLayout = {
  size: [2 * W3 + CORE, SLOT_02[1] + LAYOUT_2BHK.size[1]],
  core: [
    { kind: 'stair', label: 'Staircase A', box: { x: W3, y: LOBBY_Y - 30, w: 10, h: 20 } },
    { kind: 'shaft', label: 'Fire exit', box: { x: W3 + 10, y: LOBBY_Y - 27, w: 9, h: 6 } },
    { kind: 'lift', label: 'Fire lift', box: { x: W3 + 10, y: LOBBY_Y - 21, w: 9, h: 8 } },
    { kind: 'shaft', label: '', box: { x: W3 + 10, y: LOBBY_Y - 13, w: 9, h: 3 } },
    { kind: 'stair', label: 'Staircase B', box: { x: W3 + 19, y: LOBBY_Y - 30, w: 11, h: 20 } },
    { kind: 'lift', label: 'Lift 1', box: { x: W3 + 1, y: LOBBY_Y - 9.5, w: 9, h: 9 } },
    { kind: 'lift', label: 'Lift 2', box: { x: W3 + 10.5, y: LOBBY_Y - 9.5, w: 9, h: 9 } },
    { kind: 'lift', label: 'Lift 3', box: { x: W3 + 20, y: LOBBY_Y - 9.5, w: 9, h: 9 } },
    { kind: 'lobby', label: 'Lift lobby', box: { x: W3, y: LOBBY_Y, w: CORE, h: 9 } },
  ],
  edges: { top: 'Central park', right: 'City skyline', bottom: 'Garden court', left: 'Aravali ridge' },
};
