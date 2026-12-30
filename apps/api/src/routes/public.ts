import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { consentText, type RoomSizes, type SiteData, type UnitStatus } from '@re/shared';
import { day, dayOf, details, later, parse, Refusal, type Tools } from '../core';
import { PROJECT } from '../seed';
import { alertTeam, siteOf } from './alerts';
import { daily } from './copies';

/** Who someone is and how to reach them. */
export const person = {
  name: z.string('Please enter your name').trim().min(1, 'Please enter your name').max(100, 'That name is too long'),
  phone: z
    .string('Please enter your phone number')
    .trim()
    .regex(/^\+?[\d\s()-]{10,20}$/, 'Please check the phone number')
    .refine((p) => /^\d{10,15}$/.test(p.replace(/\D/g, '')), 'Please check the phone number'),
};

const Visit = z.object({
  ...person,
  day,
  consent: z.literal(true, 'Please tick the box so that we may call you'),
  unitId: z.string().max(20).nullish(),
  page: z.string().max(200).nullish(),
  /** Not on the form: only a program filling in everything it finds writes here. */
  website: z.string().optional(),
});

/** The name under which the host may keep the project's answer, and by which it is told to forget it. */
export const SHOWN = 'project';

const visitDay = (d: string) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** What the website itself may ask, without a login. */
export function publicRoutes(app: FastifyInstance, o: Tools & { site?: string }) {
  const { db, now } = o;
  app.get('/project', { config: { open: true } }, async (_req, reply): Promise<SiteData> => {
    const types = await db.query<SiteData['types'][number] & { rooms: RoomSizes }>('select id, name, beds, baths, carpet_area as "carpetArea", rooms from unit_types where project_id = $1 order by id', [PROJECT]);
    // A sold home's price never leaves the server.
    const units = await db.query<{ id: string; towerId: string; floorNumber: number; slotCode: string; unitTypeId: string; status: UnitStatus; price: number | null; area: number | null; rooms: RoomSizes }>(
      `select id, tower_id as "towerId", floor_number as "floorNumber", slot_code as "slotCode", unit_type_id as "unitTypeId", status,
              case when status = 'sold' then null else price end as price, carpet_area as area, rooms
       from units where project_id = $1 order by tower_id, floor_number, slot_code`,
      [PROJECT],
    );
    // A browser always asks. Vercel answers for us, from a copy near the visitor: it lasts until something
    // is changed in the panel (then it is thrown away), and is what visitors see if this server or the
    // database can't be reached. Should the throwing away ever fail, it is made afresh after an hour.
    reply.header('cache-control', 'no-cache');
    reply.header('vercel-cdn-cache-control', 'public, s-maxage=3600, stale-while-revalidate=604800, stale-if-error=604800');
    reply.header('vercel-cache-tag', SHOWN);
    return {
      details: await details(db),
      types: types.map(({ rooms, ...t }) => (Object.keys(rooms).length ? { ...t, rooms } : t)),
      units: units.map(({ area, rooms, ...u }) => ({ ...u, ...(area === null ? {} : { carpetArea: area }), ...(Object.keys(rooms).length ? { rooms } : {}) })),
    };
  });

  app.post('/enquiries', { config: { open: true, rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req) => {
    const v = parse(Visit, req.body);
    if (v.website) return { ok: true };
    // A day either side of the server's own, for clocks elsewhere; and within the year.
    if (v.day < dayOf(now() - 864e5) || v.day > dayOf(now() + 366 * 864e5)) throw new Refusal(400, 'Please choose a day in the coming year', 'invalid', { field: 'day' });
    const key = v.phone.replace(/\D/g, '').slice(-10);
    const unit = v.unitId ? (await db.query<{ id: string }>('select id from units where project_id = $1 and id = $2', [PROJECT, v.unitId]))[0]?.id : undefined;
    const at = new Date(now());
    // The same form sent twice (a double tap, a retry) is one enquiry.
    const twice = await db.query('select 1 from enquiries where phone_key = $1 and unit_id is not distinct from $2 and visit_day = $3 and created_at > $4', [key, unit ?? null, v.day, new Date(now() - 5 * 60e3)]);
    if (!twice.length) {
      const d = await details(db);
      const [e] = await db.query<{ id: number }>('insert into enquiries (project_id, created_at, name, phone, phone_key, visit_day, unit_id, page, consent_text, consent_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $2) returning id', [
        PROJECT,
        at,
        v.name,
        v.phone,
        key,
        v.day,
        unit ?? null,
        v.page ?? null,
        consentText(d),
      ]);
      later(o, alertTeam(o, siteOf(o, req.host), { title: 'New enquiry', body: `${unit ? `Home ${unit}, w` : 'W'}ould like to visit on ${visitDay(v.day)}`, url: `/admin/enquiries/${e.id}` }));
    }
    return { ok: true };
  });

  /** For the host to ask each night (vercel.json). Open, as it can do nothing but make today's copy, once. */
  app.get('/daily', { config: { open: true, rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    await daily(o);
    return { ok: true };
  });
}
