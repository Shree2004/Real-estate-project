import { bounds, draftOpenings, rectOutline, type LayoutRoom, type Opening, type PlateLayout, type Pt, type RoomKind, type Side, type UnitLayout } from '../layout';

/**
 * Layouts in feet, traced from the builder's typical floor plan (3 homes a floor).
 * Each home type is drawn once; the floor plate places it, mirrored where need be.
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

function layout(opts: {
  size: [number, number];
  /** Sides of the home that get windows (the others face the core, the lobby or a neighbour). */
  outside: Side[];
  /** The front door: the wall it is in, and how far along that wall its middle is. */
  entry: { side: Side; at: number };
  rooms: Spec[];
  outdoor: Spec[];
  links?: [string, string][];
  /** Walls without windows though they are outside: [room, side of the room]. */
  closed?: [string, Side][];
}): UnitLayout {
  const rooms = opts.rooms.map(room);
  const outdoor = opts.outdoor.map(room);
  const [W, H] = opts.size;
  const { side, at } = opts.entry;
  const entry: Opening =
    side === 'left' || side === 'right'
      ? { kind: 'entry', a: [side === 'left' ? 0 : W, at - 1.75], b: [side === 'left' ? 0 : W, at + 1.75] }
      : { kind: 'entry', a: [at - 1.75, side === 'top' ? 0 : H], b: [at + 1.75, side === 'top' ? 0 : H] };
  const shut = (o: Opening) =>
    o.kind === 'window' &&
    (opts.closed ?? []).some(([name, s]) => {
      const r = rooms.find((x) => x.name === name);
      if (!r) return false;
      const b = bounds(r.outline);
      const [mx, my] = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
      const near = (v: number, t: number) => Math.abs(v - t) < 0.05;
      const inX = mx > b.x && mx < b.x + b.w;
      const inY = my > b.y && my < b.y + b.h;
      return s === 'top' ? inX && near(my, b.y) : s === 'bottom' ? inX && near(my, b.y + b.h) : s === 'left' ? inY && near(mx, b.x) : inY && near(mx, b.x + b.w);
    });
  return {
    size: opts.size,
    rooms,
    outdoor,
    openings: draftOpenings(rooms, outdoor, opts.size, opts.outside, entry, opts.links).filter((o) => !shut(o)),
    walls: { outer: 0.9, inner: 0.45, height: 9.5 },
  };
}

/**
 * 3 BHK, as on the builder's plan (home 01; home 03 is its mirror). Bedrooms down the left,
 * a 3′6″ passage across the middle, living and dining on the right with the balcony off the
 * living room, kitchen and utility at the bottom by the front door. The steps in the outline
 * are the shafts and cut-outs of the plan; the right side faces the core.
 */
export const LAYOUT_3BHK = layout({
  size: [38, 33.5],
  outside: ['top', 'left', 'bottom', 'right'],
  entry: { side: 'bottom', at: 36 },
  rooms: [
    ['Master bedroom', [[0, 0], [11, 0], [11, 3], [11, 13.5], [11, 17], [7.5, 17], [7.5, 12.5], [0, 12.5]]],
    ['Master toilet', 0, 12.5, 7.5, 4.5],
    ['Bedroom 2', [[11, 3], [20.5, 3], [20.5, 7.5], [20.5, 13.5], [11, 13.5]]],
    ['Toilet 2', 20.5, 7.5, 5, 6],
    ['Living', [[25.5, 7.5], [38, 7.5], [38, 17], [25.5, 17], [25.5, 13.5]]],
    ['Passage', 11, 13.5, 14.5, 3.5],
    ['Bedroom 3', [[7.5, 17], [11, 17], [18, 17], [18, 22], [18, 27], [7.5, 27]]],
    ['Toilet 3', 18, 17, 7.5, 5],
    ['Dining', [[25.5, 17], [38, 17], [38, 27], [34, 27], [25.5, 27], [25.5, 22]]],
    ['Utility', 22.5, 27, 3, 6.5],
    ['Kitchen', 25.5, 27, 8.5, 6.5],
    ['Foyer', 34, 27, 4, 6.5],
  ],
  outdoor: [['Balcony', 28, 3, 10, 4.5]],
  links: [
    ['Master toilet', 'Master bedroom'],
    ['Toilet 2', 'Passage'],
    ['Toilet 3', 'Passage'],
    ['Utility', 'Kitchen'],
  ],
  // The core is to the right of the dining room and the foyer; shafts behind the others.
  closed: [
    ['Dining', 'right'],
    ['Foyer', 'right'],
    ['Dining', 'left'],
    ['Bedroom 2', 'right'],
    ['Bedroom 3', 'right'],
  ],
});

/**
 * 2 BHK, as on the builder's plan (home 02): the 3 BHK without its third bedroom. Bedrooms
 * across the top, the passage below them, one long living and dining room on the right with
 * the balcony, kitchen and utility at the bottom by the front door.
 */
export const LAYOUT_2BHK = layout({
  size: [33.5, 33.5],
  outside: ['top', 'left', 'right'],
  entry: { side: 'bottom', at: 31 },
  rooms: [
    ['Master bedroom', [[0, 0], [10, 0], [10, 13.5], [10, 17], [7, 17], [7, 12.5], [0, 12.5]]],
    ['Master toilet', 0, 12.5, 7, 4.5],
    ['Bedroom 2', [[10, 0], [20.5, 0], [20.5, 7.5], [20.5, 13.5], [10, 13.5]]],
    ['Living', [[20.5, 7.5], [33.5, 7.5], [33.5, 17], [20.5, 17], [20.5, 13.5]]],
    ['Passage', 10, 13.5, 10.5, 3.5],
    ['Toilet 2', 10, 17, 7, 5],
    ['Dining', [[17, 17], [20.5, 17], [33.5, 17], [33.5, 27], [28.5, 27], [19.5, 27], [17, 27], [17, 22]]],
    ['Utility', 16, 27, 3.5, 6.5],
    ['Kitchen', 19.5, 27, 9, 6.5],
    ['Foyer', 28.5, 27, 5, 6.5],
  ],
  outdoor: [['Balcony', 23.5, 3, 10, 4.5]],
  links: [
    ['Master toilet', 'Master bedroom'],
    ['Toilet 2', 'Passage'],
    ['Utility', 'Kitchen'],
  ],
  // Shafts behind these walls.
  closed: [
    ['Dining', 'left'],
    ['Bedroom 2', 'right'],
  ],
});

/**
 * The typical floor: the two 3 BHKs side by side with an open cut-out between their living
 * rooms, the core (stairs, fire lift, three lifts) below the cut-out, the lift lobby joining
 * the front doors, and the 2 BHK below the lobby with its balcony on the garden side.
 * The slab's outline follows the homes, the core and the lobby.
 */
export const PLATE_LAYOUT: PlateLayout = {
  size: [96, 73],
  core: [
    { kind: 'stair', label: 'Staircase A', box: { x: 38, y: 17, w: 7, h: 10 } },
    { kind: 'lift', label: 'Fire lift', box: { x: 45, y: 17, w: 6, h: 5 } },
    { kind: 'shaft', label: 'Shaft', box: { x: 45, y: 22, w: 6, h: 5 } },
    { kind: 'stair', label: 'Staircase B', box: { x: 51, y: 17, w: 7, h: 10 } },
    { kind: 'lift', label: 'Lift 1', box: { x: 38.5, y: 27.5, w: 6, h: 6 } },
    { kind: 'lift', label: 'Lift 2', box: { x: 45, y: 27.5, w: 6, h: 6 } },
    { kind: 'lift', label: 'Lift 3', box: { x: 51.5, y: 27.5, w: 6, h: 6 } },
    { kind: 'lobby', label: 'Lift lobby', box: { x: 34, y: 33.5, w: 28, h: 6 } },
  ],
  edges: { top: 'Central park', right: 'City skyline', bottom: 'Garden court', left: 'Aravali ridge' },
};
