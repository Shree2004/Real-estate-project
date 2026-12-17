/**
 * Demo floor plan drawings, in plan units (the sheet is 1000 × 720).
 *
 * Each floor plate is a slab with the lift lobby in the middle and homes round
 * it. A home is drawn from a room template laid out for the north-west corner
 * (outside walls top and left, front door bottom right) and mirrored into place.
 * Real projects will swap these for the client's own plan drawing with home
 * outlines traced over it in the admin panel.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface PlanRoom extends Rect {
  name: string;
  kind: 'room' | 'wet' | 'foyer' | 'outdoor';
}

export interface PlanUnit {
  /** Slot code on the floor plate (A, B, P1…). */
  code: string;
  rect: Rect;
  rooms: PlanRoom[];
  /** Balconies and terraces, outside the slab. */
  outdoor: PlanRoom[];
  /** Outside walls: these get windows. */
  facades: Side[];
  /** Front door, on the lobby side of the foyer. */
  door: { x: number; y: number; side: Side };
  /** Where the home's code badge sits. */
  badge: { x: number; y: number };
}

export interface FloorDrawing {
  width: number;
  height: number;
  plate: Rect;
  units: PlanUnit[];
  /** Lifts and the main stair, above the lobby. */
  lifts: Rect;
  lobby: Rect;
  /** Second stair and service shafts, below the lobby. */
  services: Rect;
  /** What lies beyond each side of the building. */
  edges: Record<Side, string>;
}

type Frac = [name: string, x: number, y: number, w: number, h: number];
interface Template {
  rooms: Frac[];
  outdoor: Frac[];
  /** Outside walls of the template as drawn (north-west corner). */
  facades: Side[];
}

const T3: Template = {
  facades: ['top', 'left'],
  rooms: [
    ['Master bed', 0, 0, 0.36, 0.5],
    ['Bed 2', 0.36, 0, 0.3, 0.5],
    ['Bed 3', 0.66, 0, 0.34, 0.4],
    ['Bath', 0.66, 0.4, 0.34, 0.2],
    ['Living · Dining', 0, 0.5, 0.5, 0.5],
    ['Bath', 0.5, 0.5, 0.16, 0.18],
    ['Kitchen', 0.5, 0.68, 0.24, 0.32],
    ['Foyer', 0.74, 0.6, 0.26, 0.4],
  ],
  outdoor: [
    ['Balcony', -0.085, 0.56, 0.085, 0.38],
    ['Balcony', 0.04, -0.1, 0.28, 0.1],
  ],
};

const T2: Template = {
  facades: ['top', 'left'],
  rooms: [
    ['Master bed', 0, 0, 0.4, 0.54],
    ['Bed 2', 0.4, 0, 0.32, 0.54],
    ['Bath', 0.72, 0, 0.28, 0.3],
    ['Bath', 0.72, 0.3, 0.28, 0.24],
    ['Living · Dining', 0, 0.54, 0.52, 0.46],
    ['Kitchen', 0.52, 0.54, 0.23, 0.46],
    ['Foyer', 0.75, 0.54, 0.25, 0.46],
  ],
  outdoor: [
    ['Balcony', -0.085, 0.6, 0.085, 0.34],
    ['Balcony', 0.05, -0.11, 0.3, 0.11],
  ],
};

const T4: Template = {
  facades: ['top', 'left'],
  rooms: [
    ['Master bed', 0, 0, 0.34, 0.4],
    ['Bed 2', 0.34, 0, 0.3, 0.4],
    ['Bed 3', 0.64, 0, 0.36, 0.34],
    ['Bath', 0.64, 0.34, 0.18, 0.16],
    ['Bath', 0.82, 0.34, 0.18, 0.16],
    ['Living · Dining', 0, 0.4, 0.46, 0.6],
    ['Bed 4', 0.46, 0.5, 0.26, 0.24],
    ['Study', 0.72, 0.5, 0.28, 0.14],
    ['Kitchen', 0.46, 0.74, 0.26, 0.26],
    ['Foyer', 0.72, 0.64, 0.28, 0.36],
  ],
  outdoor: [
    ['Balcony', -0.085, 0.46, 0.085, 0.46],
    ['Balcony', 0.04, -0.09, 0.3, 0.09],
  ],
};

/** Penthouse: a whole side of the floor, outside walls top, left and bottom, door on the right. */
const TP: Template = {
  facades: ['top', 'left', 'bottom'],
  rooms: [
    ['Master suite', 0, 0, 0.52, 0.28],
    ['Bed 2', 0.52, 0, 0.48, 0.2],
    ['Bath', 0.52, 0.2, 0.48, 0.12],
    ['Living · Dining', 0, 0.28, 0.52, 0.38],
    ['Foyer', 0.52, 0.32, 0.48, 0.2],
    ['Kitchen', 0.52, 0.52, 0.48, 0.18],
    ['Bed 3', 0, 0.66, 0.52, 0.34],
    ['Bath', 0.52, 0.7, 0.18, 0.3],
    ['Bed 4', 0.7, 0.7, 0.3, 0.3],
  ],
  outdoor: [
    ['Terrace', -0.12, 0.3, 0.12, 0.34],
    ['Terrace', 0.04, -0.08, 0.44, 0.08],
    ['Terrace', 0.04, 1, 0.42, 0.08],
  ],
};

const kindOf = (name: string): PlanRoom['kind'] =>
  name === 'Foyer' ? 'foyer' : /Bath|Kitchen/.test(name) ? 'wet' : 'room';

const FLIP_X: Record<Side, Side> = { left: 'right', right: 'left', top: 'top', bottom: 'bottom' };
const FLIP_Y: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'left', right: 'right' };

/** Lay a template into a home's outline, mirrored left-right and/or top-bottom. */
function place(code: string, t: Template, r: Rect, mx: boolean, my: boolean): PlanUnit {
  const map = ([name, fx, fy, fw, fh]: Frac, kind?: PlanRoom['kind']): PlanRoom => ({
    name,
    kind: kind ?? kindOf(name),
    x: r.x + (mx ? 1 - fx - fw : fx) * r.w,
    y: r.y + (my ? 1 - fy - fh : fy) * r.h,
    w: fw * r.w,
    h: fh * r.h,
  });
  const rooms = t.rooms.map((f) => map(f));
  const foyer = rooms.find((room) => room.kind === 'foyer')!;
  const side: Side = mx ? 'left' : 'right';
  return {
    code,
    rect: r,
    rooms,
    outdoor: t.outdoor.map((f) => map(f, 'outdoor')),
    facades: t.facades.map((s) => (mx ? FLIP_X[s] : s)).map((s) => (my ? FLIP_Y[s] : s)),
    // The door opens onto the lift lobby, so keep it within the lobby's height.
    door: { x: side === 'right' ? foyer.x + foyer.w : foyer.x, y: Math.min(424, Math.max(298, foyer.y + foyer.h / 2)), side },
    badge: { x: foyer.x + foyer.w / 2, y: foyer.y + foyer.h / 2 },
  };
}

const PLATE: Rect = { x: 100, y: 90, w: 800, h: 540 };
const CORE_X0 = 440;
const CORE_X1 = 560;
const common = {
  width: 1000,
  height: 720,
  plate: PLATE,
  lifts: { x: CORE_X0, y: 90, w: CORE_X1 - CORE_X0, h: 190 },
  lobby: { x: CORE_X0, y: 280, w: CORE_X1 - CORE_X0, h: 160 },
  services: { x: CORE_X0, y: 440, w: CORE_X1 - CORE_X0, h: 190 },
  edges: { top: 'Central park', right: 'City skyline', bottom: 'Garden court', left: 'Aravali ridge' } as Record<Side, string>,
};
const left = (y: number, h: number): Rect => ({ x: PLATE.x, y, w: CORE_X0 - PLATE.x, h });
const right = (y: number, h: number): Rect => ({ x: CORE_X1, y, w: PLATE.x + PLATE.w - CORE_X1, h });

const TYPICAL: FloorDrawing = {
  ...common,
  units: [
    place('A', T3, left(90, 270), false, false),
    place('B', T2, right(90, 245), true, false),
    place('C', T4, right(335, 295), true, true),
    place('D', T3, left(360, 270), false, true),
  ],
};

const PENTHOUSE: FloorDrawing = {
  ...common,
  units: [place('P1', TP, left(90, 540), false, false), place('P2', TP, right(90, 540), true, false)],
};

const DRAWINGS: Record<string, FloorDrawing> = { 'fp-typical': TYPICAL, 'fp-penthouse': PENTHOUSE };

export function drawingFor(floorPlateId: string): FloorDrawing {
  return DRAWINGS[floorPlateId] ?? TYPICAL;
}
