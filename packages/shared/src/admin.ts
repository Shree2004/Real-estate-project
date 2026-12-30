/** What the site, the API and the admin panel agree on: roles, stages and the shapes that travel between them. */
import type { Project, UnitStatus } from './types';

// ---------------------------------------------------------------- roles

export type Role = 'owner' | 'manager' | 'sales';
export const ROLES: Role[] = ['owner', 'manager', 'sales'];

/** Off: on a laptop any password will do. Online the API always asks for at least 10 characters that aren't easy to guess. */
export const STRICT_PASSWORDS: boolean = false;

export type Action =
  /** Mark a home open, on hold or sold. */
  | 'homes.status'
  /** Prices, areas, room sizes, notes; many homes at once; home types. */
  | 'homes.edit'
  /** Everyone's enquiries, not only one's own and those nobody has taken. */
  | 'enquiries.all'
  | 'enquiries.erase'
  | 'export'
  | 'settings'
  | 'people'
  | 'activity'
  /** The daily copies: see them, download everything, put one back. */
  | 'backups';

const MAY: Record<Role, Action[]> = {
  owner: ['homes.status', 'homes.edit', 'enquiries.all', 'enquiries.erase', 'export', 'settings', 'people', 'activity', 'backups'],
  manager: ['homes.status', 'homes.edit', 'enquiries.all', 'enquiries.erase', 'export'],
  sales: ['homes.status'],
};

/** The API asks this before every change; the panel asks it to leave out what a person can't use. */
export const can = (role: Role, action: Action): boolean => MAY[role].includes(action);

// ---------------------------------------------------------------- enquiries

export type Stage = 'new' | 'called' | 'visit' | 'visited' | 'negotiating' | 'booked' | 'lost';
export const STAGES: { id: Stage; name: string }[] = [
  { id: 'new', name: 'New' },
  { id: 'called', name: 'Called' },
  { id: 'visit', name: 'Visit booked' },
  { id: 'visited', name: 'Visited' },
  { id: 'negotiating', name: 'Negotiating' },
  { id: 'booked', name: 'Booked' },
  { id: 'lost', name: 'Not interested' },
];

/** How someone came to us. All but the first are written in by the team. */
export type Source = 'site' | 'walkin' | 'call' | 'broker' | 'referral' | 'other';
export const SOURCES: { id: Source; name: string }[] = [
  { id: 'site', name: 'Website' },
  { id: 'walkin', name: 'Walk-in' },
  { id: 'call', name: 'Phone call' },
  { id: 'broker', name: 'Broker' },
  { id: 'referral', name: 'Referral' },
  { id: 'other', name: 'Another way' },
];

export interface Enquiry {
  id: number;
  createdAt: string;
  /** Null once the person's details have been erased. */
  name: string | null;
  phone: string | null;
  /** The day of the visit: as asked for, until the team changes it. YYYY-MM-DD. */
  visitDay: string | null;
  /** HH:MM, once agreed. */
  visitTime: string | null;
  unitId: string | null;
  /** The page they were on. */
  page: string | null;
  source: Source;
  stage: Stage;
  assignedTo: string | null;
  followUp: string | null;
  lastContactAt: string | null;
  erasedAt: string | null;
  /** How many enquiries came from this phone number. */
  times: number;
  version: number;
}

export interface EnquiryNote {
  id: number;
  at: string;
  by: string;
  kind: 'note' | 'call';
  body: string;
}

// ---------------------------------------------------------------- homes

/** A room's own size, in inches: [along the plan's x, along its y], where it differs from the drawing. */
export type RoomSizes = Record<string, [number, number]>;

export interface AdminHome {
  id: string;
  towerId: string;
  floorNumber: number;
  slotCode: string;
  unitTypeId: string;
  status: UnitStatus;
  /** Whole rupees, as all money here. */
  price: number;
  parkingCharge: number;
  otherCharges: number;
  gstPercent: number;
  /** Square feet; null follows the home type. */
  carpetArea: number | null;
  balconyArea: number | null;
  builtUpArea: number | null;
  rooms: RoomSizes;
  parkingSpaces: number | null;
  furnishing: string | null;
  possession: string | null;
  /** Who it is held for, or the buyer: never on the site. */
  statusNote: string | null;
  notes: string | null;
  updatedAt: string;
  version: number;
}

export interface AdminType {
  id: string;
  name: string;
  beds: number;
  baths: number;
  carpetArea: number;
  rooms: RoomSizes;
  version: number;
}

/** Everything a buyer would pay before stamp duty and registration. */
export const allIn = (h: Pick<AdminHome, 'price' | 'parkingCharge' | 'otherCharges' | 'gstPercent'>): number => {
  const sum = h.price + h.parkingCharge + h.otherCharges;
  return sum + Math.round((sum * h.gstPercent) / 100);
};

// ---------------------------------------------------------------- people and the log

export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  /** Has set a password. */
  joined: boolean;
  /** Confirms with a code from an app. */
  code: boolean;
  lastLogin: string | null;
}

export interface Change {
  id: number;
  at: string;
  by: string;
  action: string;
  kind: string;
  subject: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

// ---------------------------------------------------------------- the project's own details

export interface SiteDetails {
  name: string;
  tagline: string;
  city: string;
  wordmark: string;
  address: string;
  nearby: { name: string; kind: string; minutes: number }[];
  amenities: { group: string; items: string[] }[];
  phone: string;
  whatsapp: string;
  reraNo: string;
  reraAuthority: string;
  reraUrl: string;
  /** Sample data: the site says so. */
  demo: boolean;
}

/** What the public site asks the API for. Never holds notes, names or the price of a sold home. */
export interface SiteData {
  details: SiteDetails;
  types: { id: string; name: string; beds: number; baths: number; carpetArea: number; rooms?: RoomSizes }[];
  units: { id: string; towerId: string; floorNumber: number; slotCode: string; unitTypeId: string; status: UnitStatus; price: number | null; carpetArea?: number; rooms?: RoomSizes }[];
}

/** Sold homes keep no price on the site. */
export const publicProject = (p: Project): Project => ({ ...p, units: p.units.map((u) => (u.status === 'sold' ? { ...u, price: null } : u)) });

/**
 * The site's project: the towers and plans as modelled in 3D (they live in the code, with their
 * renders), and everything that is said about them from the database.
 */
export function assemble(drawn: Project, data: SiteData): Project {
  const d = data.details;
  return {
    ...drawn,
    name: d.name,
    tagline: d.tagline,
    city: d.city,
    branding: { ...drawn.branding, wordmark: d.wordmark },
    location: { address: d.address, nearby: d.nearby },
    amenities: d.amenities,
    contact: { phone: d.phone, whatsapp: d.whatsapp },
    reraNo: d.reraNo,
    reraAuthority: d.reraAuthority || undefined,
    reraUrl: d.reraUrl || undefined,
    demo: d.demo,
    unitTypes: drawn.unitTypes.map((t) => {
      const own = data.types.find((x) => x.id === t.id);
      return own ? { ...t, name: own.name, beds: own.beds, baths: own.baths, carpetArea: own.carpetArea, layout: withSizes(t.layout, own.rooms) } : t;
    }),
    units: data.units,
  };
}

/** The layout with the sizes to quote for some of its rooms; the drawing itself stays. */
export function withSizes<L extends Project['unitTypes'][number]['layout']>(layout: L, rooms?: RoomSizes): L {
  if (!layout || !rooms || !Object.keys(rooms).length) return layout;
  const sized = <R extends { name: string }>(r: R): R => (rooms[r.name] ? { ...r, size: [rooms[r.name][0] / 12, rooms[r.name][1] / 12] } : r);
  return { ...layout, rooms: layout.rooms.map(sized), outdoor: layout.outdoor.map(sized) };
}

/** What a visitor agrees to on the Book a visit form; kept with the enquiry word for word. */
export const consentText = (d: Pick<SiteDetails, 'name' | 'wordmark'>): string =>
  `I agree that ${d.wordmark} may call, text or WhatsApp me about my visit and ${d.name}, even if my number is on the DND register. I have read the privacy notice`;

/** The same for someone who said so to one of the team, who then writes them in. */
export const consentSaid = (d: Pick<SiteDetails, 'name' | 'wordmark'>, to: string): string => `Said to ${to}: ${d.wordmark} may call, text or WhatsApp me about ${d.name}`;

// ---------------------------------------------------------------- alerts and copies

/** What an alert says. No names or numbers: a phone shows it while locked. */
export interface Alert {
  title: string;
  body: string;
  /** Where a tap leads. */
  url: string;
}

/** A copy of everything, as listed. */
export interface CopyInfo {
  id: number;
  at: string;
  why: 'daily' | 'before';
  homes: number;
  enquiries: number;
}
/** What putting a copy back would change, or has changed. */
export interface CopyEffect {
  /** When the copy was made. */
  made: string;
  homes: { id: string; fields: string[] }[];
  types: string[];
  settings: string[];
  /** How many enquiries that are gone come back. */
  enquiries: number;
}

// ---------------------------------------------------------------- changing many prices at once

export type PriceChange = { by: 'percent' | 'amount' | 'perSqft'; value: number };

/** The new price of a home, to the nearest thousand rupees. */
export function repriced(price: number, area: number, change: PriceChange): number {
  const next = change.by === 'percent' ? price * (1 + change.value / 100) : change.by === 'amount' ? price + change.value : area * change.value;
  return Math.max(0, Math.round(next / 1000) * 1000);
}
