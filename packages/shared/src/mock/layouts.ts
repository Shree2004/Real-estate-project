import { draftOpenings, rectOutline, type LayoutRoom, type Opening, type PlateLayout, type Pt, type RoomKind, type Side, type UnitLayout } from '../layout';

/**
 * Layouts in feet, traced from the builder's typical floor plan (3 homes a floor).
 * Each home type is drawn once; the floor plate places it, mirrored where need be.
 */

const kindOf = (name: string): RoomKind =>
  /Foyer|Hall/i.test(name)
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
  outside: Side[];
  /** The front door: the wall it is in, and how far along that wall its middle is. */
  entry: { side: Side; at: number };
  rooms: Spec[];
  outdoor: Spec[];
  links?: [string, string][];
}): UnitLayout {
  const rooms = opts.rooms.map(room);
  const outdoor = opts.outdoor.map(room);
  const [W, H] = opts.size;
  const { side, at } = opts.entry;
  const entry: Opening =
    side === 'left' || side === 'right'
      ? { kind: 'entry', a: [side === 'left' ? 0 : W, at - 1.75], b: [side === 'left' ? 0 : W, at + 1.75] }
      : { kind: 'entry', a: [at - 1.75, side === 'top' ? 0 : H], b: [at + 1.75, side === 'top' ? 0 : H] };
  return {
    size: opts.size,
    rooms,
    outdoor,
    openings: draftOpenings(rooms, outdoor, opts.size, opts.outside, entry, opts.links),
    walls: { outer: 0.9, inner: 0.45, height: 9.5 },
  };
}

/**
 * 3 BHK · 1,098 sq ft carpet, as in the typical floor plan (home 01; home 03 is its mirror).
 * Drawn for the west wing: outside walls top, left and bottom, front door on the right
 * onto the lift lobby. Bedrooms down the outside, living and dining by the core.
 */
export const LAYOUT_3BHK = layout({
  size: [41, 33.5],
  outside: ['top', 'left', 'bottom'],
  entry: { side: 'right', at: 21 },
  rooms: [
    ['Master bedroom', 0, 0, 12, 15],
    ['Master toilet', 0, 15, 8, 5],
    ['Bedroom 2', 12, 0, 11, 12],
    ['Toilet 2', 23, 0, 5, 8],
    ['Living', 28, 0, 13, 16],
    ['Dining', 31, 16, 10, 9.5],
    ['Hall', [[12, 12], [23, 12], [23, 8], [28, 8], [28, 16], [31, 16], [31, 25.5], [12, 25.5], [12, 22.5], [8, 22.5], [8, 15], [12, 15]]],
    ['Bedroom 3', 0, 22.5, 12, 11],
    ['Toilet 3', 12, 25.5, 5, 8],
    ['Utility', 17, 25.5, 5, 8],
    ['Kitchen', 22, 25.5, 10, 8],
  ],
  outdoor: [['Balcony', 29.5, -5, 11.5, 5]],
  links: [
    ['Master toilet', 'Master bedroom'],
    ['Toilet 3', 'Bedroom 3'],
    ['Utility', 'Kitchen'],
  ],
});

/**
 * 2 BHK · 812 sq ft carpet, as in the typical floor plan (home 02). Drawn for the south side:
 * front door at the top onto the lift lobby, outside walls left, right and bottom.
 */
export const LAYOUT_2BHK = layout({
  size: [39.5, 25],
  outside: ['left', 'bottom', 'right'],
  entry: { side: 'top', at: 20 },
  rooms: [
    ['Toilet', 0, 0, 8, 5],
    ['Toilet 2', 12, 0, 5, 8],
    ['Hall', [[0, 5], [8, 5], [8, 0], [12, 0], [12, 8], [17, 8], [17, 0], [23, 0], [23, 13], [12, 13], [12, 11], [0, 11]]],
    ['Master bedroom', 0, 11, 12, 14],
    ['Bedroom 2', 12, 13, 11, 12],
    ['Dining', 23, 0, 8.5, 9],
    ['Living', 23, 9, 11.5, 16],
    ['Kitchen', 31.5, 0, 8, 9],
    ['Utility', 34.5, 9, 5, 7],
  ],
  outdoor: [['Balcony', 23.25, 25, 11, 5]],
  links: [['Utility', 'Kitchen']],
});

/**
 * The typical floor: two 3 BHKs either side of the core, a 2 BHK below it (110′ × 58′6″).
 * The core: staircase A, the fire exit over the fire lift, staircase B (fire / service);
 * three passenger lifts; the lift lobby all three homes open onto.
 */
export const PLATE_LAYOUT: PlateLayout = {
  size: [109, 58.5],
  outline: [
    [0, 0],
    [109, 0],
    [109, 33.5],
    [74.25, 33.5],
    [74.25, 58.5],
    [34.75, 58.5],
    [34.75, 33.5],
    [0, 33.5],
  ],
  core: [
    { kind: 'stair', label: 'Staircase A', box: { x: 41, y: 0, w: 8.5, h: 13 } },
    { kind: 'shaft', label: 'Fire exit', box: { x: 49.5, y: 0, w: 10, h: 5.5 } },
    { kind: 'lift', label: 'Fire lift', box: { x: 49.5, y: 5.5, w: 10, h: 7.5 } },
    { kind: 'stair', label: 'Staircase B', box: { x: 59.5, y: 0, w: 8.5, h: 13 } },
    { kind: 'lift', label: 'Lift 1', box: { x: 42.5, y: 13.5, w: 7, h: 6.5 } },
    { kind: 'lift', label: 'Lift 2', box: { x: 51, y: 13.5, w: 7, h: 6.5 } },
    { kind: 'lift', label: 'Lift 3', box: { x: 59.5, y: 13.5, w: 7, h: 6.5 } },
    { kind: 'lobby', label: 'Lift lobby', box: { x: 41, y: 20.5, w: 27, h: 13 } },
  ],
  edges: { top: 'Central park', right: 'City skyline', bottom: 'Garden court', left: 'Aravali ridge' },
};
