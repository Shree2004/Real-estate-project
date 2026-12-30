import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, type Action, type Role, type SiteDetails } from '@re/shared';
import type { Db } from './db';
import { PROJECT } from './seed';

/** Something to tell the person, in plain words. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  code: boolean;
  session: string;
}

export interface Tools {
  db: Db;
  now: () => number;
  /** Cookies over https only. */
  secure: boolean;
  /** Asked of whoever makes the first Owner login; not needed on this computer. */
  setupKey: string | null;
  /** What the site shows has changed: a copy of it kept on the way to visitors is out of date. */
  changed?: () => Promise<void>;
  /** Lets work go on after the answer has been sent, where the host would otherwise stop. */
  later?: (work: Promise<unknown>) => void;
  /** Hands an alert to a browser's own service; its answer, as an HTTP status. */
  push?: Push;
}

export interface Device {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}
export type Push = (to: Device, text: string, keys: { publicKey: string; privateKey: string; site: string }) => Promise<number>;

/** Not waited for; what goes wrong is only noted. */
export const later = (o: Tools, work: Promise<unknown>) => {
  const quiet = work.catch((e: Error) => console.error('Something left for later failed:', e.message));
  if (o.later) o.later(quiet);
};

declare module 'fastify' {
  interface FastifyRequest {
    me: Me | null;
  }
  interface FastifyContextConfig {
    /** Works without being logged in. */
    open?: boolean;
    /** Works for an Owner who has yet to set up the code app. */
    early?: boolean;
    /** The right it takes. */
    may?: Action;
    /** Changes what the site shows. */
    shown?: boolean;
  }
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const first = r.error.issues[0];
  // In a list of homes, which one it is about.
  const [list, n] = first.path;
  const of = list === 'items' && typeof n === 'number' ? (input as { items: { id?: unknown }[] }).items[n]?.id : undefined;
  throw new Refusal(400, typeof of === 'string' ? `Home ${of}: ${first.message}` : first.message, 'invalid', { field: first.path.join('.') });
}

export const who = (req: FastifyRequest): Me => {
  if (!req.me) throw new Refusal(401, 'Please log in', 'login');
  return req.me;
};
export const demand = (me: Me, action: Action) => {
  if (!can(me.role, action)) throw new Refusal(403, 'Your role does not allow this', 'role');
};

/** Today in India, YYYY-MM-DD. */
export const dayOf = (ms: number) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);

export const day = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/, 'Please give a date')
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'That date does not exist')
  // Half a year typed (0020) is a date too, but nobody's.
  .refine((d) => d >= '2000' && d < '2100', 'Please check the year');

// ---------------------------------------------------------------- rows

/** A table's columns by the names used in the code. */
export type Columns = Record<string, string>;
export const pick = (c: Columns, of = '') => Object.entries(c).map(([k, v]) => `${of}${v} as "${k}"`).join(', ');

/** "set a = $1, b = $2" for the given changes; lists and objects go in as JSON. */
export function setting(c: Columns, changes: Record<string, unknown>, from = 1) {
  const keys = Object.keys(changes);
  const json = (v: unknown) => typeof v === 'object' && v !== null;
  return {
    sql: keys
      .map((k, i) => {
        if (!Object.hasOwn(c, k)) throw new Error(`No column for ${k}`);
        return `${c[k]} = $${i + from}${json(changes[k]) ? '::jsonb' : ''}`;
      })
      .join(', '),
    values: keys.map((k) => (json(changes[k]) ? JSON.stringify(changes[k]) : changes[k])),
  };
}

const alike = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const [x, y] = [Object.entries(a), Object.entries(b)];
  return x.length === y.length && x.every(([k, v]) => alike(v, (b as Record<string, unknown>)[k]));
};

/** Only what really differs from what is stored. */
export const differing = <T extends object>(stored: T, changes: Partial<T>): Partial<T> =>
  Object.fromEntries(Object.entries(changes).filter(([k, v]) => v !== undefined && !alike(stored[k as keyof T], v))) as Partial<T>;

// ---------------------------------------------------------------- the log

/** Fields that may name a buyer: the log says they changed, never what they say. */
const PRIVATE = new Set(['statusNote', 'notes']);
const shown = (o: Record<string, unknown> | null) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, PRIVATE.has(k) ? (v ? 'written' : null) : v])) : null);

export interface Entry {
  action: string;
  kind: 'home' | 'type' | 'enquiry' | 'settings' | 'person' | 'login' | 'export';
  subject?: string | null;
  before?: object | null;
  after?: object | null;
}

export async function log(db: Db, me: { id: string | null; name: string }, e: Entry) {
  await db.query('insert into activity (project_id, user_id, user_name, action, kind, subject, before, after) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)', [
    PROJECT,
    me.id,
    me.name,
    e.action,
    e.kind,
    e.subject ?? null,
    e.before ? JSON.stringify(shown(e.before as Record<string, unknown>)) : null,
    e.after ? JSON.stringify(shown(e.after as Record<string, unknown>)) : null,
  ]);
}

/** The stored values of the fields that are about to change. */
export const former = <T extends object>(stored: T, changes: object) => Object.fromEntries(Object.keys(changes).map((k) => [k, stored[k as keyof T]]));

// ---------------------------------------------------------------- the project's own details

export const DETAILS: Columns = {
  name: 'name',
  tagline: 'tagline',
  city: 'city',
  wordmark: 'wordmark',
  address: 'address',
  nearby: 'nearby',
  amenities: 'amenities',
  phone: 'phone',
  whatsapp: 'whatsapp',
  reraNo: 'rera_no',
  reraAuthority: 'rera_authority',
  reraUrl: 'rera_url',
  demo: 'demo',
};
export const details = async (db: Db) => (await db.query<SiteDetails>(`select ${pick(DETAILS)} from projects where id = $1`, [PROJECT]))[0];

// ---------------------------------------------------------------- files for Excel

/** A CSV that Excel opens as it should: marked as UTF-8, and no cell can run as a formula. */
export function sendCsv(reply: FastifyReply, name: string, head: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${name}"`)
    .send(`\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`);
}
