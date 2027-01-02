import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, consentSaid, SOURCES, STAGES, type Enquiry, type EnquiryNote, type Source, type Stage } from '@re/shared';
import type { Db } from '../db';
import { changesOf } from './homes';
import { eraseFromCopies, daily } from './copies';
import { person } from './public';
import { day, dayOf, demand, details, differing, former, later, log, parse, pick, Refusal, sendCsv, setting, who, type Columns, type Me, type Tools } from '../core';
import { PROJECT } from '../seed';

const COLS: Columns = {
  id: 'id',
  createdAt: 'created_at',
  name: 'name',
  phone: 'phone',
  visitDay: 'visit_day',
  visitTime: 'visit_time',
  unitId: 'unit_id',
  page: 'page',
  source: 'source',
  stage: 'stage',
  assignedTo: 'assigned_to',
  followUp: 'follow_up',
  lastContactAt: 'last_contact_at',
  erasedAt: 'erased_at',
  version: 'version',
};
const SELECT = `select ${pick(COLS, 'e.')}, (select count(*)::int from enquiries o where o.phone_key = e.phone_key) as times from enquiries e`;

const stage = z.enum(STAGES.map((s) => s.id) as [Stage, ...Stage[]]);
const Changes = z
  .strictObject({
    stage,
    assignedTo: z.uuid().nullable(),
    visitDay: day.nullable(),
    visitTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Please give a time').nullable(),
    followUp: day.nullable(),
    unitId: z.string().trim().max(20).transform((s) => s || null).nullable(),
  })
  .partial();

/** Someone who rang or walked in, written in by the team. */
const Added = z.object({
  ...person,
  source: z.enum(SOURCES.map((s) => s.id).filter((s) => s !== 'site') as [Source, ...Source[]], 'Please choose how they came'),
  unitId: Changes.shape.unitId,
  visitDay: Changes.shape.visitDay,
  note: z.string().trim().max(4000, 'At most 4,000 characters').default(''),
  agreed: z.literal(true, 'Please ask whether you may call them, and tick the box'),
});

/** Sales see their own and those nobody has taken; the others see all. */
const within = (me: Me, param: number) => (can(me.role, 'enquiries.all') ? { sql: 'true', values: [] } : { sql: `(e.assigned_to is null or e.assigned_to = $${param})`, values: [me.id] });

export function enquiryRoutes(app: FastifyInstance, o: Tools) {
  const { db, now } = o;
  const one = async (t: Db, me: Me, id: string, lock = '') => {
    const w = within(me, 3);
    const [e] = /^\d{1,15}$/.test(id) ? await t.query<Enquiry>(`${SELECT} where e.project_id = $1 and e.id = $2 and ${w.sql} ${lock}`, [PROJECT, Number(id), ...w.values]) : [];
    if (!e) throw new Refusal(404, 'There is no such enquiry, or it belongs to someone else');
    return e;
  };

  app.get('/enquiries', (req) => {
    const w = within(who(req), 2);
    return db.query<Enquiry>(`${SELECT} where e.project_id = $1 and ${w.sql} order by e.created_at desc, e.id desc limit 5000`, [PROJECT, ...w.values]);
  });

  app.post('/enquiries', async (req) => {
    const me = who(req);
    const b = parse(Added, req.body);
    return db.tx(async (t) => {
      if (b.unitId && !(await t.query('select 1 from units where project_id = $1 and id = $2', [PROJECT, b.unitId])).length) throw new Refusal(400, `There is no home ${b.unitId}`, 'invalid', { field: 'unitId' });
      const at = new Date(now());
      // Whoever rang or stood at the desk has been spoken to; and whoever writes them in keeps them.
      const met = b.source === 'walkin' || b.source === 'call';
      const stage: Stage = b.visitDay && b.visitDay >= dayOf(now()) ? 'visit' : b.source === 'walkin' ? 'visited' : b.source === 'call' ? 'called' : 'new';
      const [{ id }] = await t.query<{ id: number }>(
        `insert into enquiries (project_id, created_at, name, phone, phone_key, visit_day, unit_id, source, stage, assigned_to, last_contact_at, consent_text, consent_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $2) returning id`,
        [PROJECT, at, b.name, b.phone, b.phone.replace(/\D/g, '').slice(-10), b.visitDay ?? null, b.unitId ?? null, b.source, stage, me.id, met ? at : null, consentSaid(await details(t), me.name)],
      );
      if (b.note) await t.query("insert into enquiry_notes (enquiry_id, user_id, at, kind, body) values ($1, $2, $3, 'note', $4)", [id, me.id, at, b.note]);
      await log(t, me, { action: 'added', kind: 'enquiry', subject: String(id), after: { source: b.source } });
      return one(t, me, String(id));
    });
  });

  /** For the number beside "Enquiries". */
  app.get('/enquiries/new', async (req) => {
    const w = within(who(req), 2);
    return (await db.query<{ count: number }>(`select count(*)::int as count from enquiries e where e.project_id = $1 and e.stage = 'new' and e.erased_at is null and ${w.sql}`, [PROJECT, ...w.values]))[0];
  });

  app.get<{ Params: { id: string } }>('/enquiries/:id', async (req) => {
    const me = who(req);
    const e = await one(db, me, req.params.id);
    const w = within(me, 3);
    const [consent] = await db.query<{ text: string; at: string }>('select consent_text as text, consent_at as at from enquiries where id = $1', [e.id]);
    return {
      enquiry: e,
      consent,
      notes: await db.query<EnquiryNote>("select n.id, n.at, coalesce(u.name, '') as by, n.kind, n.body from enquiry_notes n left join users u on u.id = n.user_id where n.enquiry_id = $1 order by n.id desc", [e.id]),
      // The same phone number, other times.
      others: await db.query<Enquiry>(`${SELECT} where e.phone_key = (select phone_key from enquiries where id = $1) and e.id <> $2 and ${w.sql} order by e.id desc`, [e.id, e.id, ...w.values]),
      history: await changesOf(db, "and kind = 'enquiry' and subject = $2", [String(e.id)], 100),
    };
  });

  app.patch<{ Params: { id: string } }>('/enquiries/:id', async (req) => {
    const me = who(req);
    const b = parse(z.object({ version: z.int(), changes: Changes }), req.body);
    return db.tx(async (t) => {
      const old = await one(t, me, req.params.id, 'for update of e');
      if (old.version !== b.version) throw new Refusal(409, 'Someone else changed this enquiry just now', 'changed', { enquiry: old });
      const changes = differing<Enquiry>(old, b.changes);
      if (!Object.keys(changes).length) return old;
      if (changes.assignedTo) {
        if (changes.assignedTo !== me.id) demand(me, 'enquiries.all');
        if (!(await t.query('select 1 from users where id = $1 and active', [changes.assignedTo])).length) throw new Refusal(400, 'That person no longer has a login');
      }
      if (changes.unitId && !(await t.query('select 1 from units where project_id = $1 and id = $2', [PROJECT, changes.unitId])).length) throw new Refusal(400, `There is no home ${changes.unitId}`, 'invalid', { field: 'unitId' });
      const set = setting(COLS, changes, 2);
      await t.query(`update enquiries set ${set.sql}, version = version + 1 where id = $1`, [old.id, ...set.values]);
      const name = async (id: unknown) => (id ? (await t.query<{ name: string }>('select name from users where id = $1', [id]))[0]?.name : null);
      const [before, after] = [former(old, changes), { ...changes } as Record<string, unknown>];
      // The log keeps the name of who has it, not a number to look up.
      if ('assignedTo' in changes) [before.assignedTo, after.assignedTo] = [await name(before.assignedTo), await name(after.assignedTo)];
      await log(t, me, { action: 'changed', kind: 'enquiry', subject: String(old.id), before, after });
      return { ...old, ...changes, version: old.version + 1 };
    });
  });

  app.post<{ Params: { id: string } }>('/enquiries/:id/notes', async (req) => {
    const me = who(req);
    const b = parse(z.object({ kind: z.enum(['note', 'call']), body: z.string().trim().max(4000, 'At most 4,000 characters').default('') }).refine((n) => n.kind === 'call' || n.body, 'Please write something'), req.body);
    return db.tx(async (t) => {
      const e = await one(t, me, req.params.id, 'for update of e');
      if (e.erasedAt) throw new Refusal(409, 'The details of this person have been erased');
      const at = new Date(now());
      const [n] = await t.query<{ id: number }>('insert into enquiry_notes (enquiry_id, user_id, at, kind, body) values ($1, $2, $3, $4, $5) returning id', [e.id, me.id, at, b.kind, b.body]);
      // A call moves a new enquiry on by itself.
      if (b.kind === 'call') {
        const on = e.stage === 'new';
        await t.query(`update enquiries set last_contact_at = $2, stage = $3, version = version + 1 where id = $1`, [e.id, at, on ? 'called' : e.stage]);
        await log(t, me, { action: 'called', kind: 'enquiry', subject: String(e.id), ...(on ? { before: { stage: 'new' }, after: { stage: 'called' } } : {}) });
      }
      return { note: { id: n.id, at: at.toISOString(), by: me.name, ...b } satisfies EnquiryNote, enquiry: await one(t, me, String(e.id)) };
    });
  });

  /** Everything this person left with us, under any of their enquiries. That they once asked stays, without who. */
  app.post<{ Params: { id: string } }>('/enquiries/:id/erase', { config: { may: 'enquiries.erase' } }, async (req) => {
    const me = who(req);
    return db.tx(async (t) => {
      const e = await one(t, me, req.params.id, 'for update of e');
      if (e.erasedAt) return { erased: 0 };
      const [{ key }] = await t.query<{ key: string }>('select phone_key as key from enquiries where id = $1', [e.id]);
      const gone = await t.query<{ id: number }>(
        `update enquiries set name = null, phone = null, phone_key = null, page = null, erased_at = $2, version = version + 1
         where id = $1 or phone_key = $3 returning id`,
        [e.id, new Date(now()), key],
      );
      for (const g of gone) {
        await t.query('delete from enquiry_notes where enquiry_id = $1', [g.id]);
        await log(t, me, { action: 'erased the details of the person in', kind: 'enquiry', subject: String(g.id) });
      }
      await eraseFromCopies(t, key);
      return { erased: gone.length };
    });
  });

  app.get('/enquiries.csv', { config: { may: 'export' } }, async (req, reply) => {
    const all = await db.query<Enquiry & { who: string | null }>(`select x.*, u.name as who from (${SELECT} where e.project_id = $1) x left join users u on u.id = x."assignedTo" order by x."createdAt" desc, x.id desc`, [PROJECT]);
    await log(db, who(req), { action: 'downloaded the enquiries', kind: 'export', after: { enquiries: all.length } });
    // Spaced out, so that Excel keeps a phone number as it is written.
    const phone = (p: string | null) => p && p.replace(/^\+?(\d{0,3}?)(\d{5})(\d{5})$/, (_m, c, a, b) => `${c ? `(${c}) ` : ''}${a} ${b}`);
    return sendCsv(
      reply,
      `enquiries-${dayOf(now())}.csv`,
      ['Number', 'Received', 'Name', 'Phone', 'Came by', 'Visit day', 'Time', 'Home', 'Stage', 'With', 'Follow up', 'Last contact'],
      all.map((e) => [
        e.id,
        dayOf(new Date(e.createdAt).getTime()),
        e.erasedAt ? 'Erased' : e.name,
        phone(e.phone),
        SOURCES.find((s) => s.id === e.source)!.name,
        e.visitDay,
        e.visitTime,
        e.unitId,
        STAGES.find((s) => s.id === e.stage)!.name,
        e.who,
        e.followUp,
        e.lastContactAt && dayOf(new Date(e.lastContactAt).getTime()),
      ]),
    );
  });

  // ------------------------------------------------------------ the dashboard's own sums

  app.get('/dashboard', async (req) => {
    const me = who(req);
    const w = within(me, 2);
    // (On a host without a nightly call, such as a laptop, this makes the day's copy.)
    later(o, daily(o));
    const today = dayOf(now());
    // Weeks begin on Monday, in India.
    const monday = `date_trunc('week', %s + interval '330 minutes')::date`;
    const how = (stage: Stage) => `count(*) filter (where e.stage = '${stage}')::int as ${stage}`;
    const weeks = await db.query<{ week: string; count: number; new: number; booked: number; lost: number }>(`select ${monday.replace('%s', "(e.created_at at time zone 'UTC')")} as week, count(*)::int as count, ${how('new')}, ${how('booked')}, ${how('lost')} from enquiries e where e.project_id = $1 and ${w.sql} group by 1 order by 1`, [PROJECT, ...w.values]);
    const stages = await db.query<{ stage: Stage; count: number }>(`select e.stage, count(*)::int as count from enquiries e where e.project_id = $1 and ${w.sql} group by 1`, [PROJECT, ...w.values]);
    const due = await db.query<Enquiry>(
      `${SELECT} where e.project_id = $1 and ${w.sql} and e.erased_at is null and e.stage not in ('booked', 'lost') and
         ((e.stage = 'new' and e.created_at < $${w.values.length + 2}) or e.follow_up <= $${w.values.length + 3} or (e.stage = 'visit' and e.visit_day <= $${w.values.length + 3}))
       order by e.created_at limit 50`,
      [PROJECT, ...w.values, new Date(now() - 864e5), today],
    );
    return { today, weeks, stages, due, latest: await changesOf(db, "and kind = 'home'", [], 8) };
  });
}
