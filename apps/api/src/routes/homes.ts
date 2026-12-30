import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { allIn, type AdminHome, type AdminType, type Change } from '@re/shared';
import type { Db } from '../db';
import { day, dayOf, demand, differing, former, log, parse, pick, Refusal, sendCsv, setting, who, type Columns, type Me, type Tools } from '../core';
import { PROJECT } from '../seed';

const HOME: Columns = {
  id: 'id',
  towerId: 'tower_id',
  floorNumber: 'floor_number',
  slotCode: 'slot_code',
  unitTypeId: 'unit_type_id',
  status: 'status',
  price: 'price',
  parkingCharge: 'parking_charge',
  otherCharges: 'other_charges',
  gstPercent: 'gst_percent',
  carpetArea: 'carpet_area',
  balconyArea: 'balcony_area',
  builtUpArea: 'built_up_area',
  rooms: 'rooms',
  parkingSpaces: 'parking_spaces',
  furnishing: 'furnishing',
  possession: 'possession',
  statusNote: 'status_note',
  notes: 'notes',
  updatedAt: 'updated_at',
  version: 'version',
};
const TYPE: Columns = { id: 'id', name: 'name', beds: 'beds', baths: 'baths', carpetArea: 'carpet_area', rooms: 'rooms', version: 'version' };

const rupees = z.number('Please enter an amount').int('Whole rupees, please').min(0, 'An amount cannot be below zero').max(1e11, 'That amount is too large');
const sqft = z.number('Please enter an area').int('Whole square feet, please').min(1, 'An area must be above zero').max(100_000, 'That area is too large');
const inches = z.number('Please enter a size').int().min(12, 'A room is at least one foot').max(2400, 'That room is too large');
const rooms = z.record(z.string().min(1).max(60), z.tuple([inches, inches]));
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .transform((s) => s || null)
    .nullable();

export const HomeChanges = z
  .strictObject({
    status: z.enum(['available', 'hold', 'sold']),
    statusNote: text(200),
    price: rupees.min(1, 'Please enter a price'),
    parkingCharge: rupees,
    otherCharges: rupees,
    gstPercent: z.number('Please enter a percentage').min(0).max(50, 'At most 50%').multipleOf(0.01, 'At most two decimals'),
    carpetArea: sqft.nullable(),
    balconyArea: z.number().int().min(0).max(100_000).nullable(),
    builtUpArea: sqft.nullable(),
    rooms,
    parkingSpaces: z.number().int().min(0).max(20, 'At most 20').nullable(),
    furnishing: text(60),
    possession: day.nullable(),
    notes: text(4000),
  })
  .partial();
export type HomeChanges = z.output<typeof HomeChanges>;

/** What Sales may touch on a home. */
const STATUS_ONLY = new Set(['status', 'statusNote']);

export const TypeChanges = z.strictObject({ name: z.string().trim().min(1, 'Please enter a name').max(40), beds: z.number().int().min(0).max(20), baths: z.number().int().min(0).max(20), carpetArea: sqft, rooms }).partial();

export const homes = (db: Db) => db.query<AdminHome>(`select ${pick(HOME)} from units where project_id = $1 order by tower_id, floor_number, slot_code`, [PROJECT]);
export const types = (db: Db) => db.query<AdminType>(`select ${pick(TYPE)} from unit_types where project_id = $1 order by beds desc, id`, [PROJECT]);
const home = async (db: Db, id: string, lock = '') => {
  const [h] = await db.query<AdminHome>(`select ${pick(HOME)} from units where project_id = $1 and id = $2 ${lock}`, [PROJECT, id]);
  if (!h) throw new Refusal(404, 'There is no such home');
  return h;
};

/** One home, changed by the version it was read at. */
export async function saveHome(t: Db, me: Me, id: string, version: number, asked: HomeChanges): Promise<AdminHome> {
  demand(me, 'homes.status');
  if (Object.keys(asked).some((k) => !STATUS_ONLY.has(k))) demand(me, 'homes.edit');
  const old = await home(t, id, 'for update');
  if (old.version !== version) throw new Refusal(409, `Home ${id} was changed by someone else just now`, 'changed', { homes: [old] });
  // An open home is kept for nobody.
  const changes = differing<AdminHome>(old, (asked.status ?? old.status) === 'available' ? { ...asked, statusNote: null } : asked);
  if (!Object.keys(changes).length) return old;
  const set = setting(HOME, changes, 3);
  const [h] = await t.query<AdminHome>(`update units set ${set.sql}, updated_at = now(), version = version + 1 where project_id = $1 and id = $2 returning ${pick(HOME)}`, [PROJECT, id, ...set.values]);
  await log(t, me, { action: 'changed', kind: 'home', subject: id, before: former(old, changes), after: changes });
  return h;
}

export async function saveType(t: Db, me: Me, id: string, version: number, asked: z.output<typeof TypeChanges>): Promise<AdminType> {
  const [old] = await t.query<AdminType>(`select ${pick(TYPE)} from unit_types where project_id = $1 and id = $2 for update`, [PROJECT, id]);
  if (!old) throw new Refusal(404, 'There is no such home type');
  if (old.version !== version) throw new Refusal(409, `${old.name} was changed by someone else just now`, 'changed', { type: old });
  const changes = differing<AdminType>(old, asked);
  if (!Object.keys(changes).length) return old;
  const set = setting(TYPE, changes, 3);
  const [n] = await t.query<AdminType>(`update unit_types set ${set.sql}, updated_at = now(), version = version + 1 where project_id = $1 and id = $2 returning ${pick(TYPE)}`, [PROJECT, old.id, ...set.values]);
  await log(t, me, { action: 'changed', kind: 'type', subject: old.name, before: former(old, changes), after: changes });
  return n;
}

export const changesOf = (db: Db, where: string, values: unknown[], limit: number) =>
  db.query<Change>(`select id, at, user_name as by, action, kind, subject, before, after from activity where project_id = $1 ${where} order by id desc limit ${limit}`, [PROJECT, ...values]);

export function homeRoutes(app: FastifyInstance, { db, now }: Tools) {
  app.get('/homes', () => homes(db));
  app.get('/types', () => types(db));

  app.patch<{ Params: { id: string } }>('/homes/:id', { config: { may: 'homes.status', shown: true } }, async (req) => {
    const b = parse(z.object({ version: z.int(), changes: HomeChanges }), req.body);
    return db.tx((t) => saveHome(t, who(req), req.params.id, b.version, b.changes));
  });

  /** Many homes: all of them are changed, or none. */
  app.post('/homes/many', { config: { may: 'homes.status', shown: true } }, async (req) => {
    const { items } = parse(z.object({ items: z.array(z.object({ id: z.string(), version: z.int(), changes: HomeChanges })).min(1, 'No homes were chosen').max(2000) }), req.body);
    const me = who(req);
    return db.tx(async (t) => {
      const clash: AdminHome[] = [];
      const done: AdminHome[] = [];
      // Always in the same order, so that two people saving many at once never wait for each other.
      for (const i of items.sort((a, b) => (a.id < b.id ? -1 : 1))) {
        try {
          done.push(await saveHome(t, me, i.id, i.version, i.changes));
        } catch (e) {
          if (!(e instanceof Refusal) || e.code !== 'changed') throw e;
          clash.push(...(e.extra!.homes as AdminHome[]));
        }
      }
      if (clash.length) throw new Refusal(409, `${clash.length === 1 ? `Home ${clash[0].id} was` : `${clash.length} homes were`} changed by someone else just now. Nothing was saved`, 'changed', { homes: clash });
      return done;
    });
  });

  app.get<{ Params: { id: string } }>('/homes/:id/history', (req) => changesOf(db, "and kind = 'home' and subject = $2", [req.params.id], 100));

  app.patch<{ Params: { id: string } }>('/types/:id', { config: { may: 'homes.edit', shown: true } }, async (req) => {
    const b = parse(z.object({ version: z.int(), changes: TypeChanges }), req.body);
    return db.tx((t) => saveType(t, who(req), req.params.id, b.version, b.changes));
  });

  app.get('/homes.csv', { config: { may: 'export' } }, async (req, reply) => {
    const [all, kinds, towers] = [await homes(db), await types(db), await db.query<{ id: string; name: string }>('select id, name from towers where project_id = $1', [PROJECT])];
    await log(db, who(req), { action: 'downloaded the homes', kind: 'export', after: { homes: all.length } });
    return sendCsv(
      reply,
      `homes-${dayOf(now())}.csv`,
      ['Home', 'Tower', 'Floor', 'Type', 'Status', 'Price', 'Parking', 'Other charges', 'GST %', 'Total', 'Carpet area', 'Balcony', 'Built-up area', 'Possession', 'Last changed'],
      all.map((h) => {
        const type = kinds.find((k) => k.id === h.unitTypeId)!;
        const status = { available: 'Open', hold: 'On hold', sold: 'Sold' }[h.status];
        return [h.id, towers.find((t) => t.id === h.towerId)!.name, h.floorNumber, type.name, status, h.price, h.parkingCharge, h.otherCharges, h.gstPercent, allIn(h), h.carpetArea ?? type.carpetArea, h.balconyArea, h.builtUpArea, h.possession, dayOf(new Date(h.updatedAt).getTime())];
      }),
    );
  });
}
