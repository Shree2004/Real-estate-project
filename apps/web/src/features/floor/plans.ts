import {
  bounds,
  innerPoint,
  isRect,
  mirrorLayout,
  windowSides,
  type Box,
  type LayoutRoom,
  type Opening,
  type Project,
  type Pt,
  type RoomKind,
  type Side,
  type UnitLayout,
} from '@re/shared';

/**
 * The floor plan as a drawing, built from the traced layouts (feet) in the
 * project data: the plate's core, and each home's layout placed (and mirrored)
 * into its slot. The sheet is in plan units, 8 to the foot, with a margin round
 * the slab for the labels of what lies beyond it.
 */

export type Rect = Box;
export type { Side };

/** Plan units per foot. */
export const SCALE = 8;
const MARGIN: Pt = [100, 90];

export interface PlanRoom extends Rect {
  name: string;
  /** How the floor is finished. */
  kind: 'room' | 'wet' | 'foyer' | 'outdoor';
  type: RoomKind;
  /** Outline in plan units. */
  poly: Pt[];
  /** Sides of its box with windows or glass doors. */
  windows: Side[];
  /** A plain rectangle (furniture is laid out in rectangles). */
  plain: boolean;
}

export interface PlanOpening {
  kind: Opening['kind'];
  a: Pt;
  b: Pt;
}

export interface PlanUnit {
  /** Slot code on the floor plate (A, B, P1…). */
  code: string;
  rect: Rect;
  rooms: PlanRoom[];
  /** Balconies and terraces, outside the slab. */
  outdoor: PlanRoom[];
  openings: PlanOpening[];
  /** Where the home's name sits, and the room (index into rooms) it sits in. */
  badge: { x: number; y: number; room: number };
  /** The home's layout as placed (mirrored if need be), in feet. */
  layout: UnitLayout;
}

export interface FloorDrawing {
  width: number;
  height: number;
  plate: Rect;
  units: PlanUnit[];
  lifts: Rect;
  lobby: Rect;
  services: Rect;
  edges: Record<Side, string>;
}

const finish = (k: RoomKind): PlanRoom['kind'] =>
  k === 'outdoor' ? 'outdoor' : k === 'bath' || k === 'kitchen' ? 'wet' : k === 'foyer' ? 'foyer' : 'room';

function build(project: Project, plateId: string): FloorDrawing {
  const plate = project.floorPlates.find((p) => p.id === plateId) ?? project.floorPlates[0];
  const pl = plate.layout!;
  const toSheet = ([x, y]: Pt, o: Pt = [0, 0]): Pt => [MARGIN[0] + (o[0] + x) * SCALE, MARGIN[1] + (o[1] + y) * SCALE];
  const box = (b: Box): Rect => ({ x: MARGIN[0] + b.x * SCALE, y: MARGIN[1] + b.y * SCALE, w: b.w * SCALE, h: b.h * SCALE });

  const units: PlanUnit[] = plate.slots.map((slot) => {
    const type = project.unitTypes.find((t) => t.id === slot.unitTypeId)!;
    const p = slot.place ?? { x: 0, y: 0 };
    const layout = mirrorLayout(type.layout!, !!p.mirrorX, !!p.mirrorY);
    const o: Pt = [p.x, p.y];
    const room = (r: LayoutRoom): PlanRoom => {
      const poly = r.outline.map((q) => toSheet(q, o));
      return { ...bounds(poly), name: r.name, kind: finish(r.kind), type: r.kind, poly, windows: windowSides(layout, r), plain: isRect(r.outline) };
    };
    const rooms = layout.rooms.map(room);
    // The home's name sits in its living room, the largest open space.
    const area = (r: LayoutRoom) => {
      const b = bounds(r.outline);
      return b.w * b.h;
    };
    const host = layout.rooms.filter((r) => r.kind === 'living').sort((a, b) => area(b) - area(a))[0] ?? layout.rooms[0];
    const [bx, by] = toSheet(innerPoint(host.outline), o);
    return {
      code: slot.code,
      rect: box({ x: p.x, y: p.y, w: layout.size[0], h: layout.size[1] }),
      rooms,
      outdoor: layout.outdoor.map(room),
      openings: layout.openings.map((op) => ({ kind: op.kind, a: toSheet(op.a, o), b: toSheet(op.b, o) })),
      badge: { x: bx, y: by, room: layout.rooms.indexOf(host) },
      layout,
    };
  });

  return {
    width: pl.size[0] * SCALE + MARGIN[0] * 2,
    height: pl.size[1] * SCALE + MARGIN[1] * 2,
    plate: box({ x: 0, y: 0, w: pl.size[0], h: pl.size[1] }),
    units,
    lifts: box(pl.core.lifts),
    lobby: box(pl.core.lobby),
    services: box(pl.core.services),
    edges: pl.edges,
  };
}

const cache = new Map<string, FloorDrawing>();

export function drawingFor(project: Project, floorPlateId: string): FloorDrawing {
  const key = `${project.id}:${floorPlateId}`;
  let d = cache.get(key);
  if (!d) cache.set(key, (d = build(project, floorPlateId)));
  return d;
}

/** SVG path for an outline. */
export const pathOf = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
