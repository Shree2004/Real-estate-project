import { feetInches, formatINR, SOURCES, STAGES, type Change, type Source, type Stage, type UnitStatus } from '@re/shared';

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'grey';
export const STATUS: Record<UnitStatus, { name: string; dot: string; tone: Tone }> = {
  // Checked for colour-blind readers, on white; the word is always there too.
  available: { name: 'Open', dot: '#0f9f6e', tone: 'green' },
  hold: { name: 'On hold', dot: '#f08a24', tone: 'amber' },
  sold: { name: 'Sold', dot: '#7c5cf0', tone: 'violet' },
};
export const STATUSES: UnitStatus[] = ['available', 'hold', 'sold'];
export const stageName = (s: Stage) => STAGES.find((x) => x.id === s)!.name;
export const sourceName = (s: Source) => SOURCES.find((x) => x.id === s)!.name;
export const STAGE_TONE: Record<Stage, Tone> = { new: 'blue', called: 'grey', visit: 'amber', visited: 'grey', negotiating: 'amber', booked: 'green', lost: 'red' };
/** In a chart: waiting for a call, in talks, booked or lost. Checked like the homes' colours, in the order they are stacked. */
export const STAGE_COLOR: Record<Stage, string> = { new: '#3b6cf6', called: '#f08a24', visit: '#f08a24', visited: '#f08a24', negotiating: '#f08a24', booked: '#0f9f6e', lost: '#ec6a70' };
export const ROLE_NAME = { owner: 'Owner', manager: 'Manager', sales: 'Sales' } as const;

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
/** ₹1,75,00,000 */
export const rupees = (n: number) => `₹${inr.format(n)}`;
export const count = (n: number) => inr.format(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

/** "1,75,00,000", "₹1,75,00,000/-", "1.75 cr", "98 lakh" or "17500000" → rupees; null when it is none of these. */
export function readRupees(text: string): number | null {
  const m = /^(?:₹|rs\.?|inr)?\s*([\d,]*\.?\d+)\s*(cr|crore|crores|l|lac|lakh|lakhs)?\.?(?:\s*\/-)?$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1].replaceAll(',', '')) * (m[2] ? (m[2].toLowerCase().startsWith('c') ? 1e7 : 1e5) : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** "13", "13.5", "13 6", 13′ 6″ or 13'6" → inches; null when it is none of these. */
export function readFeet(text: string): number | null {
  const t = text.trim().replace(/[’′]/g, "'").replace(/[”″]|''/g, '"');
  const m = /^(\d{1,3})(?:\s*(?:'|ft|feet)?\s*(\d{1,2})\s*(?:"|in|inches)?|\s*(?:'|ft|feet))?$/i.exec(t);
  if (m && (m[2] === undefined || Number(m[2]) < 12)) return Number(m[1]) * 12 + Number(m[2] ?? 0);
  const d = /^(\d{1,3}\.\d+)\s*(?:'|ft|feet)?$/i.exec(t);
  return d ? Math.round(Number(d[1]) * 12) : null;
}
export const feet = (inches: number) => feetInches(inches / 12);

/** A list in parts, in the order the parts first come up. */
export function groups<T>(list: T[], of: (t: T) => string): [string, T[]][] {
  const by = new Map<string, T[]>();
  for (const t of list) by.set(of(t), [...(by.get(of(t)) ?? []), t]);
  return [...by];
}

// ---------------------------------------------------------------- days

const asDate = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d);
export const today = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
const daysFrom = (d: string) => {
  const [a, b] = [asDate(d), new Date()];
  return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime() - new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()) / 864e5);
};
/** "Today", "Tomorrow", "Fri 3 Jan". */
export function dayName(d: string): string {
  const n = daysFrom(d);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  const x = asDate(d);
  return x.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(x.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
/** The same in the middle of a sentence: "today", but still "Fri 3 Jan". */
export const mid = (s: string) => (/^(Just|Today|Tomorrow|Yesterday|Walk-in|Phone call|Broker|Referral|Another way)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
/** "Today, 5:20 pm". */
export const stamp = (iso: string) => `${dayName(iso)}, ${time(iso)}`;
/** "5 min ago", "Yesterday, 4:12 pm". */
export function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60e3);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 12 && daysFrom(iso) === 0) return `${Math.round(min / 60)} h ago`;
  return stamp(iso);
}

// ---------------------------------------------------------------- the log, in words

const money = (v: unknown) => (typeof v === 'number' ? (v >= 1e5 ? formatINR(v) : rupees(v)) : 'none');
const area = (v: unknown) => (v === null || v === undefined ? 'as the type' : `${count(v as number)} sq ft`);
const plain = (v: unknown) => (v === null || v === undefined || v === '' ? 'none' : String(v));
const onDay = (v: unknown) => (v ? dayName(String(v)) : 'none');

const FIELD: Record<string, [string, (v: unknown) => string]> = {
  status: ['Status', (v) => STATUS[v as UnitStatus]?.name ?? plain(v)],
  price: ['Price', money],
  parkingCharge: ['Parking charge', money],
  otherCharges: ['Other charges', money],
  gstPercent: ['GST', (v) => `${v}%`],
  carpetArea: ['Carpet area', area],
  balconyArea: ['Balcony', area],
  builtUpArea: ['Built-up area', area],
  parkingSpaces: ['Parking spaces', plain],
  furnishing: ['Furnishing', plain],
  possession: ['Possession', onDay],
  stage: ['Stage', (v) => (v ? stageName(v as Stage) : 'none')],
  source: ['Came by', (v) => mid(sourceName(v as Source))],
  assignedTo: ['With', (v) => (v ? String(v) : 'nobody')],
  visitDay: ['Visit', onDay],
  visitTime: ['Time', plain],
  followUp: ['Follow up', onDay],
  unitId: ['Home', plain],
  role: ['Role', (v) => ROLE_NAME[v as keyof typeof ROLE_NAME] ?? plain(v)],
  name: ['Name', plain],
  tagline: ['Tagline', plain],
  city: ['City', plain],
  wordmark: ['Developer', plain],
  address: ['Address', plain],
  phone: ['Phone', plain],
  whatsapp: ['WhatsApp', plain],
  reraNo: ['RERA number', plain],
  reraAuthority: ['RERA authority', plain],
  reraUrl: ['RERA website', plain],
  demo: ['Marked as imaginary', (v) => (v ? 'yes' : 'no')],
  beds: ['Bedrooms', plain],
  baths: ['Bathrooms', plain],
};
/** Changed as a whole: what they say is too long for a line, or private. */
const WHOLE: Record<string, string> = { rooms: 'Room sizes', statusNote: 'Note on the status', notes: 'Notes', nearby: 'Places nearby', amenities: 'Amenities' };

/** What a field is called. */
export const fieldName = (k: string) => WHOLE[k] ?? FIELD[k]?.[0] ?? k;

/** What someone else saved in the places being typed in. */
export const meanwhileWords = (theirs: object) => `Saved in the meantime: ${changeWords({ before: null, after: theirs as Record<string, unknown> }).join(', ')}. Save puts yours in its place, Discard keeps that one`;

export function changeWords(c: Pick<Change, 'before' | 'after'>): string[] {
  const { before, after } = c;
  if (!after) return [];
  return Object.keys(after).flatMap((k) => {
    if (WHOLE[k]) return after[k] === null ? [`${WHOLE[k]} cleared`] : [`${WHOLE[k]} changed`];
    const f = FIELD[k];
    if (!f) return [];
    return before && k in before ? [`${f[0]} ${f[1](before[k])} to ${f[1](after[k])}`] : [`${f[0]} ${f[1](after[k])}`];
  });
}
