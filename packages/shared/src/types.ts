import type { PlateLayout, SlotPlacement, UnitLayout } from './layout';

export type UnitStatus = 'available' | 'sold' | 'hold';
/** day ≈ 11:30 am – 12:30 pm (the default), sunset ≈ 6:30 pm (the render as shot), night ≈ 8–9 pm. */
export type TimeOfDay = 'day' | 'sunset' | 'night';

export interface Branding {
  /** The realtor or developer group's name, shown as the nav bar wordmark. */
  wordmark: string;
  /** Initials for the logo mark. */
  monogram: string;
  /** Accent colour (CTAs, highlights). */
  accent: string;
}

/** A point in pixels. */
export type Point = [number, number];

/** How the tower is shown on the front page: the 3D renders and scenery made for it. */
export interface TowerElevation {
  /** Folder with the towers' shapes and renders and the sky and gardens round them (hero/scene.ts). */
  assets: string;
  /** Picture credit; omitted for the developer's own render. */
  credit?: { author: string; source: string; url: string };
}

export interface Floor {
  number: number;
  floorPlateId: string;
}

export interface Tower {
  id: string;
  name: string;
  elevation: TowerElevation;
  floors: Floor[];
}

export interface FloorSlot {
  code: string;
  /** Wing of the building the home sits in (0 = the main one). */
  wing: number;
  unitTypeId: string;
  side: string;
  facing: string;
  /** Where the home sits on the plate (feet), and whether its layout is mirrored. */
  place?: SlotPlacement;
}

export interface FloorPlate {
  id: string;
  name: string;
  slots: FloorSlot[];
  /** The slab and its core, traced from the floor's blueprint. */
  layout?: PlateLayout;
}

export interface UnitType {
  id: string;
  name: string;
  beds: number;
  baths: number;
  /** Carpet area in sq ft. */
  carpetArea: number;
  /** Rooms, walls, doors and windows, traced from the blueprint (feet). */
  layout?: UnitLayout;
}

export interface Unit {
  id: string;
  towerId: string;
  floorNumber: number;
  slotCode: string;
  unitTypeId: string;
  status: UnitStatus;
  /** Price in INR; null for a sold home, whose price the site never gets. */
  price: number | null;
  /** Sq ft, where this home differs from its type. */
  carpetArea?: number;
  /** Room sizes in inches, where they differ from its type. */
  rooms?: Record<string, [number, number]>;
}

/**
 * A camera stop on the front page. The camera turns a little from stop to stop, forward
 * along the list and back the same way, so that each stop's tower stands in the middle.
 */
export interface EstateView {
  id: string;
  /** The tower in the middle at this stop; its floors are the ones you can pick. */
  towerId: string;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  city: string;
  reraNo: string;
  /** The real-estate regulator the project is registered with, and its website (RERA Act 2016, s. 11(2)). */
  reraAuthority?: string;
  reraUrl?: string;
  /** Sample data for a demo: the site says so, and nothing on it is an offer. */
  demo?: boolean;
  contact: { phone: string; whatsapp: string };
  /** Where the project is and what is close by. */
  location?: { address: string; nearby: { name: string; kind: string; minutes: number }[] };
  /** What the estate offers, grouped. */
  amenities?: { group: string; items: string[] }[];
  branding: Branding;
  towers: Tower[];
  /** Camera stops, in turning order. Defaults to one per tower. */
  views?: EstateView[];
  floorPlates: FloorPlate[];
  unitTypes: UnitType[];
  units: Unit[];
}
