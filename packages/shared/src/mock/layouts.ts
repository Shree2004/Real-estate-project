import { draftOpenings, rectOutline, type LayoutRoom, type Opening, type PlateLayout, type Pt, type RoomKind, type Side, type UnitLayout } from '../layout';

/**
 * Demo layouts, in feet, as they would be traced from the builder's drawings.
 * Each home type is drawn for the north-west corner of the floor (outside
 * walls at the top and left, front door on the right onto the lift lobby);
 * the floor plate mirrors it into the other corners.
 */

const kindOf = (name: string): RoomKind =>
  /Foyer|Hall/i.test(name)
    ? 'foyer'
    : /Bath|Powder/i.test(name)
      ? 'bath'
      : /Kitchen/i.test(name)
        ? 'kitchen'
        : /Living/i.test(name)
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

function layout(opts: { size: [number, number]; outside: Side[]; entryY: number; rooms: Spec[]; outdoor: Spec[]; links?: [string, string][] }): UnitLayout {
  const rooms = opts.rooms.map(room);
  const outdoor = opts.outdoor.map(room);
  const [W] = opts.size;
  const entry: Opening = { kind: 'entry', a: [W, opts.entryY - 1.75], b: [W, opts.entryY + 1.75] };
  return {
    size: opts.size,
    rooms,
    outdoor,
    openings: draftOpenings(rooms, outdoor, opts.size, opts.outside, entry, opts.links),
    walls: { outer: 0.9, inner: 0.45, height: 9.5 },
  };
}

/** 3 BHK · 42′6″ × 33′9″ */
export const LAYOUT_3BHK = layout({
  size: [42.5, 33.75],
  outside: ['top', 'left'],
  entryY: 27,
  rooms: [
    ['Foyer', [[20, 14.5], [42.5, 14.5], [42.5, 33.75], [32, 33.75], [32, 18.5], [20, 18.5]]],
    ['Master bed', 0, 0, 15, 14.5],
    ['Master bath', 15, 0, 6.5, 7.25],
    ['Bath 2', 15, 7.25, 6.5, 7.25],
    ['Bed 2', 21.5, 0, 10.5, 14.5],
    ['Bed 3', 32, 0, 10.5, 14.5],
    ['Living · Dining', 0, 14.5, 20, 19.25],
    ['Kitchen', 20, 18.5, 12, 9],
    ['Bath 3', 20, 27.5, 12, 6.25],
  ],
  outdoor: [
    ['Balcony', -3.6, 18.9, 3.6, 12.8],
    ['Balcony', 1.7, -3.4, 11.9, 3.4],
  ],
  links: [
    ['Master bath', 'Master bed'],
    ['Bath 2', 'Bed 2'],
  ],
});

/** 2 BHK · 42′6″ × 30′7″ */
export const LAYOUT_2BHK = layout({
  size: [42.5, 30.625],
  outside: ['top', 'left'],
  entryY: 26.5,
  rooms: [
    ['Foyer', [[15, 14], [42.5, 14], [42.5, 30.625], [32.5, 30.625], [32.5, 18], [15, 18]]],
    ['Master bed', 0, 0, 15, 18],
    ['Master bath', 15, 0, 6.5, 7],
    ['Bath 2', 15, 7, 6.5, 7],
    ['Bed 2', 21.5, 0, 11, 14],
    ['Kitchen', 32.5, 0, 10, 14],
    ['Living · Dining', 0, 18, 32.5, 12.625],
  ],
  outdoor: [
    ['Balcony', -3.6, 18.6, 3.6, 10.4],
    ['Balcony', 2.1, -3.4, 12.8, 3.4],
  ],
  links: [
    ['Master bath', 'Master bed'],
    ['Bath 2', 'Foyer'],
  ],
});

/** 4 BHK + Study · 42′6″ × 36′11″ */
export const LAYOUT_4BHK = layout({
  size: [42.5, 36.875],
  outside: ['top', 'left'],
  entryY: 29,
  rooms: [
    ['Foyer', [[17, 14], [42.5, 14], [42.5, 18], [36.5, 18], [36.5, 25], [42.5, 25], [42.5, 36.875], [33, 36.875], [33, 18], [17, 18]]],
    ['Master bed', 0, 0, 14.5, 14],
    ['Master bath', 14.5, 0, 6, 7],
    ['Bath 2', 14.5, 7, 6, 7],
    ['Bed 2', 20.5, 0, 11, 14],
    ['Bed 3', 31.5, 0, 11, 14],
    ['Living · Dining', 0, 14, 17, 22.875],
    ['Kitchen', 17, 18, 16, 8],
    ['Bed 4', 17, 26, 10, 10.875],
    ['Study', 27, 26, 6, 10.875],
    ['Bath 3', 36.5, 18, 6, 7],
  ],
  outdoor: [
    ['Balcony', -3.6, 17, 3.6, 16.9],
    ['Balcony', 1.7, -3.3, 12.75, 3.3],
  ],
  links: [
    ['Master bath', 'Master bed'],
    ['Bath 2', 'Bed 2'],
  ],
});

/** Penthouse · a whole side of the floor, 42′6″ × 67′6″, outside walls top, left and bottom. */
export const LAYOUT_PENTHOUSE = layout({
  size: [42.5, 67.5],
  outside: ['top', 'left', 'bottom'],
  entryY: 28.35,
  rooms: [
    ['Foyer', [[22, 18], [42.5, 18], [42.5, 40], [31, 40], [31, 22], [22, 22]]],
    ['Master suite', 0, 0, 22, 22],
    ['Master bath', 22, 0, 9, 10],
    ['Bath 2', 22, 10, 9, 8],
    ['Bed 2', 31, 0, 11.5, 18],
    ['Living · Dining', 0, 22, 31, 18],
    ['Kitchen', 31, 40, 11.5, 16],
    ['Powder', 31, 56, 11.5, 11.5],
    ['Bed 3', 0, 40, 15.5, 18],
    ['Bath 3', 0, 58, 15.5, 9.5],
    ['Hall', 15.5, 40, 5, 9.5],
    ['Bath 4', 20.5, 40, 10.5, 9.5],
    ['Bed 4', 15.5, 49.5, 15.5, 18],
  ],
  outdoor: [
    ['Terrace', -5.1, 23, 5.1, 15],
    ['Terrace', -5.1, 42, 5.1, 14],
    ['Terrace', 1.7, -5.4, 18.7, 5.4],
  ],
  links: [
    ['Master bath', 'Master suite'],
    ['Bath 2', 'Bed 2'],
    ['Bath 3', 'Bed 3'],
    ['Bath 4', 'Bed 4'],
    ['Powder', 'Kitchen'],
  ],
});

/** The slab: 100′ × 67′6″ with the lift core in the middle. */
export const PLATE_LAYOUT: PlateLayout = {
  size: [100, 67.5],
  core: {
    lifts: { x: 42.5, y: 0, w: 15, h: 23.75 },
    lobby: { x: 42.5, y: 23.75, w: 15, h: 20 },
    services: { x: 42.5, y: 43.75, w: 15, h: 23.75 },
  },
  edges: { top: 'Central park', right: 'City skyline', bottom: 'Garden court', left: 'Aravali ridge' },
};
