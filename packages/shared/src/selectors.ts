import type { Project, Unit, UnitType } from './types';

export interface FloorSummary {
  floorNumber: number;
  total: number;
  available: number;
  units: (Unit & { type: UnitType })[];
  minArea: number;
  minPrice: number | null;
}

export function floorSummary(project: Project, towerId: string, floorNumber: number): FloorSummary {
  const typeById = new Map(project.unitTypes.map((t) => [t.id, t]));
  const units = project.units
    .filter((u) => u.towerId === towerId && u.floorNumber === floorNumber)
    .sort((a, b) => a.slotCode.localeCompare(b.slotCode))
    .map((u) => ({ ...u, type: typeById.get(u.unitTypeId)! }));
  const open = units.filter((u) => u.status === 'available');
  return {
    floorNumber,
    total: units.length,
    available: open.length,
    units,
    // "From X sq ft" should describe homes you can still buy, when there are any.
    minArea: Math.min(...(open.length ? open : units).map((u) => u.type.carpetArea)),
    minPrice: open.length ? Math.min(...open.map((u) => u.price)) : null,
  };
}

/** ₹1,23,45,678 → "₹1.23 Cr"; below a crore → "₹85.4 L". */
export function formatINR(value: number): string {
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  return `₹${(value / 1e5).toFixed(1)} L`;
}

export function formatArea(sqft: number): string {
  return `${sqft.toLocaleString('en-IN')} sq ft`;
}
