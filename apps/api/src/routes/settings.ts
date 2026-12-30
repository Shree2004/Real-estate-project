import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ROLES, type Person, type Role, type SiteDetails } from '@re/shared';
import type { Db } from '../db';
import { changesOf } from './homes';
import { email, passwordLink, personName } from './login';
import { DETAILS, differing, former, log, parse, pick, Refusal, setting, who, type Me, type Tools } from '../core';
import { PROJECT } from '../seed';

const line = (max = 200) => z.string().trim().max(max, `At most ${max} characters`);
export const Details = z
  .strictObject({
    name: line(80).min(1, 'Please enter a name'),
    tagline: line(),
    city: line(80),
    wordmark: line(80).min(1, 'Please enter the developer’s name'),
    address: line(300),
    nearby: z.array(z.strictObject({ name: line(80).min(1, 'Please enter a place'), kind: line(40), minutes: z.number('Please enter the minutes').int().min(0).max(600) })).max(30, 'At most 30 places'),
    amenities: z.array(z.strictObject({ group: line(60).min(1, 'Please enter a heading'), items: z.array(line(80).min(1)).max(30) })).max(12, 'At most 12 groups'),
    phone: line(30).regex(/^\+?[\d\s()-]{8,}$/, 'Please check the phone number'),
    whatsapp: line(30).regex(/^\+?[\d\s()-]{8,}$/, 'Please check the WhatsApp number'),
    reraNo: line(80),
    reraAuthority: line(),
    // Shown as a link on the site, so nothing but a web address.
    reraUrl: line(300).refine((u) => !u || /^https?:\/\/[^\s]+$/.test(u), 'A web address starts with https://'),
    demo: z.boolean(),
  })
  .partial();
type Versioned = SiteDetails & { version: number };
const COLS = { ...DETAILS, version: 'version' };

const PEOPLE = 'select id, name, email, role, active, password_hash is not null as joined, totp_on as code, last_login as "lastLogin" from users';

export const details = async (t: Db, lock = '') => (await t.query<Versioned>(`select ${pick(COLS)} from projects where id = $1 ${lock}`, [PROJECT]))[0];

export async function saveDetails(t: Db, me: Me, version: number, asked: z.output<typeof Details>): Promise<Versioned> {
  const old = await details(t, 'for update');
  if (old.version !== version) throw new Refusal(409, 'Someone else changed the settings just now', 'changed', { details: old });
  const changes = differing<Versioned>(old, asked);
  if (!Object.keys(changes).length) return old;
  const set = setting(COLS, changes, 2);
  const [d] = await t.query<Versioned>(`update projects set ${set.sql}, updated_at = now(), version = version + 1 where id = $1 returning ${pick(COLS)}`, [PROJECT, ...set.values]);
  await log(t, me, { action: 'changed', kind: 'settings', before: former(old, changes), after: changes });
  return d;
}

export function settingsRoutes(app: FastifyInstance, { db, now }: Tools) {

  /** What every page of the panel needs: the towers, and who enquiries can go to. */
  app.get('/base', async () => ({
    details: await details(db),
    towers: await db.query('select id, name from towers where project_id = $1 order by position', [PROJECT]),
    team: await db.query('select id, name, active from users order by name'),
  }));

  app.patch('/details', { config: { may: 'settings', shown: true } }, async (req) => {
    const b = parse(z.object({ version: z.int(), changes: Details }), req.body);
    return db.tx((t) => saveDetails(t, who(req), b.version, b.changes));
  });

  // ------------------------------------------------------------ people

  const person = async (t: Db, id: string) => {
    const [p] = z.uuid().safeParse(id).success ? await t.query<Person>(`${PEOPLE} where id = $1`, [id]) : [];
    if (!p) throw new Refusal(404, 'There is no such person');
    return p;
  };
  const people = { config: { may: 'people' } } as const;
  const role = z.enum(ROLES as [Role, ...Role[]]);

  app.get('/people', people, () => db.query<Person>(`${PEOPLE} order by active desc, name`));

  app.post('/people', people, async (req) => {
    const b = parse(z.object({ name: personName, email, role }), req.body);
    return db.tx(async (t) => {
      const [u] = await t.query<{ id: string }>('insert into users (name, email, role) values ($1, $2, $3) on conflict (email) do nothing returning id', [b.name, b.email, b.role]);
      if (!u) throw new Refusal(409, 'Someone with that email already has a login', 'invalid', { field: 'email' });
      await log(t, who(req), { action: 'invited', kind: 'person', subject: b.name, after: { role: b.role } });
      return { person: await person(t, u.id), link: await passwordLink(t, u.id, now()) };
    });
  });

  app.patch<{ Params: { id: string } }>('/people/:id', people, async (req) => {
    const me = who(req);
    const b = parse(z.strictObject({ name: personName, role, active: z.boolean() }).partial(), req.body);
    return db.tx(async (t) => {
      await t.run('lock table users in share row exclusive mode');
      const old = await person(t, req.params.id);
      const changes = differing<Person>(old, b);
      if (!Object.keys(changes).length) return old;
      if (old.id === me.id && (changes.role || changes.active === false)) throw new Refusal(409, 'You cannot change your own role or switch yourself off');
      const set = setting({ name: 'name', role: 'role', active: 'active' }, changes, 2);
      await t.query(`update users set ${set.sql} where id = $1`, [old.id, ...set.values]);
      // A new role counts from the next login; someone switched off is out at once, and hands back their enquiries.
      if (changes.role || changes.active === false) await t.query('delete from sessions where user_id = $1', [old.id]);
      if (changes.active === false) {
        await t.query('delete from password_links where user_id = $1', [old.id]);
        await t.query("update enquiries set assigned_to = null, version = version + 1 where assigned_to = $1 and stage not in ('booked', 'lost')", [old.id]);
      }
      await log(t, me, { action: changes.active === false ? 'switched off' : changes.active ? 'switched on' : 'changed', kind: 'person', subject: old.name, before: former(old, changes), after: changes });
      return person(t, old.id);
    });
  });

  /** For a forgotten password, or an invitation that went missing. */
  app.post<{ Params: { id: string } }>('/people/:id/link', people, (req) =>
    db.tx(async (t) => {
      const p = await person(t, req.params.id);
      if (!p.active) throw new Refusal(409, `${p.name} is switched off`);
      await log(t, who(req), { action: 'made a password link', kind: 'person', subject: p.name });
      return { person: p, link: await passwordLink(t, p.id, now()) };
    }),
  );

  /** For a lost phone: they set the code app up again. */
  app.post<{ Params: { id: string } }>('/people/:id/code-off', people, (req) =>
    db.tx(async (t) => {
      const p = await person(t, req.params.id);
      if (p.id === who(req).id) throw new Refusal(409, 'Another Owner has to do this for you');
      await t.query("update users set totp_on = false, totp_secret = null, totp_step = 0, spare_codes = '[]' where id = $1", [p.id]);
      await t.query('delete from sessions where user_id = $1', [p.id]);
      await log(t, who(req), { action: 'removed the code app', kind: 'person', subject: p.name });
      return person(t, p.id);
    }),
  );

  app.get('/activity', { config: { may: 'activity' } }, async (req) => {
    const q = parse(z.object({ before: z.coerce.number().int().positive().optional(), kind: z.enum(['home', 'type', 'enquiry', 'settings', 'person', 'login', 'export']).optional(), find: z.string().trim().max(100).optional() }), req.query);
    const values: unknown[] = [];
    const where = [
      q.before && `and id < $${values.push(q.before) + 1}`,
      q.kind && `and kind = $${values.push(q.kind) + 1}`,
      q.find && ((n) => `and (user_name ilike $${n} or subject ilike $${n} or action ilike $${n})`)(values.push(`%${q.find.replace(/[\\%_]/g, '\\$&')}%`) + 1),
    ];
    return changesOf(db, where.filter(Boolean).join(' '), values, 50);
  });
}
