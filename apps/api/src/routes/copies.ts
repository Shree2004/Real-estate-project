import { gunzipSync, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SOURCES, STAGES, type CopyEffect, type CopyInfo, type Source, type Stage } from '@re/shared';
import type { Db } from '../db';
import { day, dayOf, differing, log, parse, Refusal, who, type Me, type Tools } from '../core';
import { PROJECT } from '../seed';
import { HomeChanges, homes, saveHome, saveType, TypeChanges, types } from './homes';
import { Details, details, saveDetails } from './settings';

/**
 * Copies of everything the panel keeps. One is made each day and kept here for a month: they undo a
 * mistake. An Owner can also download one as a file: that one survives the database itself. Neither
 * holds passwords, logins or the activity log.
 */
const KEEP_DAYS = 30;

const when = z.iso.datetime({ offset: true });
const short = z.string().max(300).nullable();
const Copy = z.object({
  of: z.literal('real-estate-copy'),
  made: when,
  details: Details,
  types: z.array(z.object({ id: z.string(), changes: TypeChanges })),
  homes: z.array(z.object({ id: z.string(), changes: HomeChanges })),
  /** Who the enquiries were with, to find them again by their email. */
  people: z.array(z.object({ id: z.string(), email: z.string() })),
  enquiries: z.array(
    z.object({
      createdAt: when,
      name: short,
      phone: short,
      visitDay: day.nullable(),
      visitTime: short,
      unitId: short,
      page: short,
      source: z.enum(SOURCES.map((s) => s.id) as [Source, ...Source[]]),
      stage: z.enum(STAGES.map((s) => s.id) as [Stage, ...Stage[]]),
      assignedTo: z.string().nullable(),
      followUp: day.nullable(),
      lastContactAt: when.nullable(),
      consentText: z.string(),
      consentAt: when,
      erasedAt: when.nullable(),
      notes: z.array(z.object({ at: when, by: z.string().nullable(), kind: z.enum(['note', 'call']), body: z.string() })),
    }),
  ),
});
type Copy = z.output<typeof Copy>;

const only = (o: object, shape: object) => Object.fromEntries(Object.entries(o).filter(([k]) => k in shape));
const phoneKey = (p: string | null) => p && p.replace(/\D/g, '').slice(-10);
/** One at a time: a copy being made can't bring back someone who is being erased. */
const alone = (t: Db) => t.query('select pg_advisory_xact_lock(4101)');

async function make(t: Db, at: number): Promise<Copy> {
  const notes = Map.groupBy(await t.query<{ of: number; at: string; by: string | null; kind: 'note' | 'call'; body: string }>('select enquiry_id as "of", at, user_id as "by", kind, body from enquiry_notes order by id'), (n) => n.of);
  const enquiries = await t.query<Omit<Copy['enquiries'][number], 'notes'> & { id: number }>(
    `select id, created_at as "createdAt", name, phone, visit_day as "visitDay", visit_time as "visitTime", unit_id as "unitId", page, source, stage, assigned_to as "assignedTo",
            follow_up as "followUp", last_contact_at as "lastContactAt", consent_text as "consentText", consent_at as "consentAt", erased_at as "erasedAt"
     from enquiries where project_id = $1 order by id`,
    [PROJECT],
  );
  return {
    of: 'real-estate-copy',
    made: new Date(at).toISOString(),
    details: only(await details(t), Details.shape),
    types: (await types(t)).map((x) => ({ id: x.id, changes: only(x, TypeChanges.shape) })),
    homes: (await homes(t)).map((h) => ({ id: h.id, changes: only(h, HomeChanges.shape) })),
    people: await t.query('select id, email from users'),
    enquiries: enquiries.map(({ id, ...e }) => ({ ...e, notes: (notes.get(id) ?? []).map(({ of: _of, ...n }) => n) })),
  };
}
const pack = (c: Copy) => gzipSync(JSON.stringify(c));

/** One of our own is taken as it is; a file may have been touched, and has to make sense. */
function unpack(body: Uint8Array, own: boolean): Copy {
  try {
    // (A Mac may have opened the file on its own: then it is plain text.)
    const text = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body, { maxOutputLength: 200 * 1024 * 1024 }) : Buffer.from(body);
    const c = JSON.parse(text.toString('utf8'));
    return own ? c : Copy.parse(c);
  } catch {
    throw new Refusal(400, 'This is not a copy made by this panel, or it is damaged', 'invalid', { field: 'file' });
  }
}

async function keep(t: Db, at: number, why: CopyInfo['why']) {
  await alone(t);
  const c = await make(t, at);
  await t.query('insert into copies (project_id, at, day, why, homes, enquiries, body) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing', [PROJECT, new Date(at), dayOf(at), why, c.homes.length, c.enquiries.length, pack(c)]);
}

/** Today's copy, unless there is one. Asked for each night by the host, and by the dashboard. */
export async function daily({ db, now }: Pick<Tools, 'db' | 'now'>) {
  if ((await db.query("select 1 from copies where project_id = $1 and day = $2 and why = 'daily'", [PROJECT, dayOf(now())])).length) return;
  await db.tx((t) => keep(t, now(), 'daily'));
  await db.query('delete from copies where project_id = $1 and at < $2', [PROJECT, new Date(now() - KEEP_DAYS * 864e5)]);
}

/** Someone who is erased leaves the copies too. */
export async function eraseFromCopies(t: Db, key: string) {
  await alone(t);
  for (const { id } of await t.query<{ id: number }>('select id from copies where project_id = $1', [PROJECT])) {
    const [{ body }] = await t.query<{ body: Uint8Array }>('select body from copies where id = $1', [id]);
    const c = unpack(body, true);
    const theirs = c.enquiries.filter((e) => phoneKey(e.phone) === key);
    if (!theirs.length) continue;
    for (const e of theirs) Object.assign(e, { name: null, phone: null, page: null, erasedAt: new Date().toISOString(), notes: [] });
    await t.query('update copies set body = $2 where id = $1', [id, pack(c)]);
  }
}

/**
 * Homes, types and settings go back to what the copy says. Enquiries are different: those here may be
 * newer than the copy, so they stay as they are, and only those that are gone altogether come back.
 */
async function putBack(t: Db, me: Me, c: Copy, look: boolean): Promise<CopyEffect> {
  const done: CopyEffect = { made: c.made, homes: [], types: [], settings: [], enquiries: 0 };
  const was = new Map(c.homes.map((h) => [h.id, h.changes]));
  for (const h of (await homes(t)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const changes = differing(h, was.get(h.id) ?? {});
    if (!Object.keys(changes).length) continue;
    if (!look) await saveHome(t, me, h.id, h.version, changes);
    done.homes.push({ id: h.id, fields: Object.keys(changes) });
  }
  for (const y of await types(t)) {
    const changes = differing(y, c.types.find((x) => x.id === y.id)?.changes ?? {});
    if (!Object.keys(changes).length) continue;
    if (!look) await saveType(t, me, y.id, y.version, changes);
    done.types.push(y.name);
  }
  const d = await details(t);
  const changes = differing(d, c.details);
  done.settings = Object.keys(changes);
  if (done.settings.length && !look) await saveDetails(t, me, d.version, changes);

  const there = new Set((await t.query<{ at: string }>('select created_at as at from enquiries where project_id = $1', [PROJECT])).map((e) => new Date(e.at).getTime()));
  const gone = c.enquiries.filter((e) => !there.has(Date.parse(e.createdAt)));
  done.enquiries = gone.length;
  if (gone.length && !look) {
    const email = new Map(c.people.map((p) => [p.id, p.email]));
    const now = new Map((await t.query<{ id: string; email: string }>('select id, email from users')).map((u) => [u.email, u.id]));
    const person = (id: string | null) => (id && now.get(email.get(id) ?? '')) ?? null;
    const units = new Set((await homes(t)).map((h) => h.id));
    const ids = await t.query<{ id: number }>("select nextval(pg_get_serial_sequence('enquiries', 'id')) as id from generate_series(1, $1::int)", [gone.length]);
    await t.query(
      `insert into enquiries (id, project_id, created_at, name, phone, phone_key, visit_day, visit_time, unit_id, page, source, stage, assigned_to, follow_up, last_contact_at, consent_text, consent_at, erased_at)
       overriding system value
       select x.id, $1, x."createdAt", x.name, x.phone, x.key, x."visitDay", x."visitTime", x.unit, x.page, x.source, x.stage, x.person, x."followUp", x."lastContactAt", x."consentText", x."consentAt", x."erasedAt"
       from jsonb_to_recordset($2::jsonb) as x (id bigint, "createdAt" timestamptz, name text, phone text, key text, "visitDay" date, "visitTime" text, unit text, page text, source text, stage text,
                                               person uuid, "followUp" date, "lastContactAt" timestamptz, "consentText" text, "consentAt" timestamptz, "erasedAt" timestamptz)`,
      [PROJECT, JSON.stringify(gone.map(({ notes: _notes, ...e }, i) => ({ ...e, id: ids[i].id, key: phoneKey(e.phone), unit: e.unitId && units.has(e.unitId) ? e.unitId : null, person: person(e.assignedTo) })))],
    );
    await t.query('insert into enquiry_notes (enquiry_id, user_id, at, kind, body) select x.of, x.person, x.at, x.kind, x.body from jsonb_to_recordset($1::jsonb) as x (of bigint, person uuid, at timestamptz, kind text, body text)', [
      JSON.stringify(gone.flatMap((e, i) => e.notes.map((n) => ({ ...n, of: ids[i].id, person: person(n.by) })))),
    ]);
  }
  return done;
}

const DOWNLOADED = 'downloaded a copy of everything';

export function copyRoutes(app: FastifyInstance, { db, now }: Tools) {
  const own = { may: 'backups' } as const;

  app.get('/copies', { config: own }, async () => ({
    copies: await db.query<CopyInfo>('select id, at, why, homes, enquiries from copies where project_id = $1 order by at desc', [PROJECT]),
    file: (await db.query<{ at: string | null }>("select max(at) as at from activity where project_id = $1 and kind = 'export' and action = $2", [PROJECT, DOWNLOADED]))[0].at,
  }));

  app.get('/copies/file', { config: own }, async (req, reply) => {
    const c = await make(db, now());
    await log(db, who(req), { action: DOWNLOADED, kind: 'export', after: { homes: c.homes.length, enquiries: c.enquiries.length } });
    const name = (c.details.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'panel';
    return reply.header('content-type', 'application/gzip').header('content-disposition', `attachment; filename="${name}-copy-${dayOf(now())}.json.gz"`).send(pack(c));
  });

  const Which = z.object({ id: z.int().optional(), file: z.string().optional() });
  const find = async ({ id, file }: z.output<typeof Which>) => {
    if (file !== undefined) return unpack(Buffer.from(file, 'base64'), false);
    const [c] = id === undefined ? [] : await db.query<{ body: Uint8Array }>('select body from copies where project_id = $1 and id = $2', [PROJECT, id]);
    if (!c) throw new Refusal(404, 'That copy is no longer kept');
    return unpack(c.body, true);
  };
  // (A file comes with the request; the host takes 4.5 MB at most.)
  const bodyLimit = 4_400_000;

  /** What putting it back would change: nothing is changed yet. */
  app.post('/copies/look', { bodyLimit, config: own }, async (req) => putBack(db, who(req), await find(parse(Which, req.body)), true));

  app.post('/copies/put-back', { bodyLimit, config: { ...own, shown: true } }, async (req) => {
    const me = who(req);
    const c = await find(parse(Which, req.body));
    return db.tx(async (t) => {
      // As it stands now, to be able to go back again.
      await keep(t, now(), 'before');
      const done = await putBack(t, me, c, false);
      await log(t, me, { action: `put back the copy of ${dayOf(Date.parse(c.made))}`, kind: 'export', after: { homes: done.homes.length, enquiries: done.enquiries } });
      return done;
    });
  });
}
