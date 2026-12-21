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

/** A point in photo pixels. */
export type Point = [number, number];

/**
 * One flat face of the building as it appears in the hero photo.
 * The quad's top and bottom edges lie on two floor lines; its left and right
 * edges are the face's vertical edges. Floor n spans level n − 1 (bottom) to n (top).
 */
export interface FacadeFace {
  /** Part of the building (0 = main tower, 1 = second tower…). */
  wing: number;
  /** Corners in photo pixels: top-left, top-right, bottom-right, bottom-left. */
  quad: [Point, Point, Point, Point];
  /** Floor level of the quad's top and bottom edges. */
  levels: [number, number];
  /** Window bays across the face, for lighting windows at night (0 = blank wall). */
  bays: number;
  /** Which way the face turns, for sun shading. */
  facing: 'left' | 'right';
  /**
   * The face keeps its own storey grid (levels count its own storeys), and floors are numbered
   * by the tower's first face: floor n here is this face's storey at the height of floor n there.
   * For blocks whose storeys don't quite line up with the main block's.
   */
  follows?: boolean;
}

/** The tower as a calibrated photograph: floors are mapped onto it in 2D. */
export interface TowerElevation {
  /**
   * Photo frame size in pixels; faces and outline use these pixels. Every tower of a
   * project shares one frame, each drawn centred on the same spot (the page places them).
   */
  width: number;
  height: number;
  /** Folder with the baked layers (sky, building, foreground, night windows). */
  assets: string;
  /** Building silhouette in photo pixels. */
  outline: Point[];
  faces: FacadeFace[];
  /** Photo credit; omitted for the developer's own render. */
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
  /** Wing of the building the home sits in (see FacadeFace.wing). */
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
  /** Price in INR. */
  price: number;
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
