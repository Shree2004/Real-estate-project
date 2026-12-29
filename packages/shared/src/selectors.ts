import { withSizes } from './admin';
import type { Project, Unit, UnitType } from './types';

const own = new WeakMap<Unit, { type: UnitType; mine: UnitType }>();

/** A home's type, with the areas and room sizes of the home itself where they differ. */
export function typeOf(project: Project, unit: Unit): UnitType {
  const type = project.unitTypes.find((t) => t.id === unit.unitTypeId)!;
  if (unit.carpetArea === undefined && !unit.rooms) return type;
  // The same object each time, so what is drawn from it isn't drawn again.
  const kept = own.get(unit);
  if (kept?.type === type) return kept.mine;
  const mine = { ...type, carpetArea: unit.carpetArea ?? type.carpetArea, layout: withSizes(type.layout, unit.rooms) };
  own.set(unit, { type, mine });
  return mine;
}

export interface FloorSummary {
  floorNumber: number;
  total: number;
  available: number;
  units: (Unit & { type: UnitType })[];
  minArea: number;
  minPrice: number | null;
}

export function floorSummary(project: Project, towerId: string, floorNumber: number): FloorSummary {
  const units = project.units
    .filter((u) => u.towerId === towerId && u.floorNumber === floorNumber)
    .sort((a, b) => a.slotCode.localeCompare(b.slotCode))
    .map((u) => ({ ...u, type: typeOf(project, u) }));
  const open = units.filter((u) => u.status === 'available');
  return {
    floorNumber,
    total: units.length,
    available: open.length,
    units,
    // "From X sq ft" should describe homes you can still buy, when there are any.
    minArea: Math.min(...(open.length ? open : units).map((u) => u.type.carpetArea)),
    minPrice: open.length ? Math.min(...open.map((u) => u.price ?? Infinity)) : null,
  };
}

/**
 * The same home (same position on the plate) on the nearest floor where it is
 * still available; ties go to the higher floor. Null when it's sold everywhere.
 */
export function nearestOpenFloor(project: Project, towerId: string, slotCode: string, floorNumber: number): number | null {
  let best: number | null = null;
  for (const u of project.units) {
    if (u.towerId !== towerId || u.slotCode !== slotCode || u.status !== 'available' || u.floorNumber === floorNumber) continue;
    const d = Math.abs(u.floorNumber - floorNumber);
    const bd = best === null ? Infinity : Math.abs(best - floorNumber);
    if (d < bd || (d === bd && u.floorNumber > (best ?? 0))) best = u.floorNumber;
  }
  return best;
}

/** "North-West" → "NW". */
export function facingShort(facing: string): string {
  return facing
    .split('-')
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

/** ₹1,23,45,678 → "₹1.23 Cr"; below a crore → "₹85.4 L". */
export function formatINR(value: number | null): string {
  if (value === null) return 'Sold';
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  return `₹${(value / 1e5).toFixed(1)} L`;
}

export function formatArea(sqft: number): string {
  return `${sqft.toLocaleString('en-IN')} sq ft`;
}
