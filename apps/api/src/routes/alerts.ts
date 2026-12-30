import type { FastifyInstance } from 'fastify';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { z } from 'zod';
import type { Alert } from '@re/shared';
import { parse, Refusal, who, type Device, type Push, type Tools } from '../core';
import type { Db } from '../db';

/**
 * Alerts on the team's phones and laptops, by the web's own push: each browser maker runs a service
 * that wakes the browser. No account with anyone, and what is sent can only be read by that browser.
 */

/** The services there are. Nothing else is ever written to, whatever address a browser claims to have. */
const SERVICES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
const known = (address: string) => {
  const u = URL.parse(address);
  return !!u && u.protocol === 'https:' && !u.port && !u.username && SERVICES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
};
const endpoint = z.string().max(1000).refine(known, 'This browser’s alerts can’t be reached from here');
const key = (max: number) => z.string().max(max).regex(/^[\w-]+=*$/);
const MOST = 10;

/** The real thing; the tests put their own in its place. */
export const push: Push = async (to, text, { publicKey, privateKey, site }) => {
  try {
    const r = await sendNotification({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, text, { vapidDetails: { subject: site, publicKey, privateKey }, TTL: 86400, urgency: 'high', timeout: 8000 });
    return r.statusCode;
  } catch (e) {
    return (e as { statusCode?: number }).statusCode ?? 0;
  }
};

interface Keys {
  publicKey: string;
  privateKey: string;
}
/** The pair the services know this site by: made once, on the first use. */
async function keys(db: Db): Promise<Keys> {
  const read = async () => (await db.query<{ value: Keys }>("select value from own_keys where name = 'alerts'"))[0]?.value;
  const there = await read();
  if (there) return there;
  await db.query("insert into own_keys (name, value) values ('alerts', $1::jsonb) on conflict do nothing", [JSON.stringify(generateVAPIDKeys())]);
  return (await read())!;
}

/** Sends to these devices; those that are no longer there are forgotten. Says how many took it. */
async function send({ db, push: hand = push }: Tools, to: Device[], site: string, alert: Alert): Promise<number> {
  if (!to.length) return 0;
  const mine = await keys(db);
  const answers = await Promise.all(to.map((d) => hand(d, JSON.stringify(alert), { ...mine, site })));
  const gone = to.filter((_, i) => answers[i] === 404 || answers[i] === 410);
  if (gone.length) await db.query('delete from devices where id = any($1::bigint[])', [gone.map((d) => d.id)]);
  const odd = answers.filter((a) => (a < 200 || a > 299) && a !== 404 && a !== 410);
  if (odd.length) console.error('Alerts not taken, with the answers:', odd.join(', '));
  return answers.filter((a) => a >= 200 && a < 300).length;
}

const OF = 'select d.id, d.endpoint, d.p256dh, d.auth from devices d';
/** To everyone on the team who asked for alerts. */
export const alertTeam = async (o: Tools, site: string, alert: Alert) => send(o, await o.db.query<Device>(`${OF} join users u on u.id = d.user_id where u.active`), site, alert);

export function alertRoutes(app: FastifyInstance, o: Tools & { site?: string }) {
  const { db } = o;
  const mine = (me: string) => db.query<Device>(`${OF} where d.user_id = $1`, [me]);

  app.get('/alerts', async (req) => ({ key: (await keys(db)).publicKey, on: (await mine(who(req).id)).map((d) => d.endpoint) }));

  app.post('/alerts', async (req) => {
    const me = who(req);
    const b = parse(z.object({ endpoint, keys: z.object({ p256dh: key(200), auth: key(100) }) }), req.body);
    await db.tx(async (t) => {
      // The same browser with someone else logged in now rings for them.
      await t.query('insert into devices (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4) on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth', [me.id, b.endpoint, b.keys.p256dh, b.keys.auth]);
      await t.query('delete from devices where user_id = $1 and id not in (select id from devices where user_id = $1 order by id desc limit $2)', [me.id, MOST]);
    });
    return { ok: true };
  });

  app.post('/alerts/off', async (req) => {
    const b = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
    await db.query('delete from devices where endpoint = $1 and user_id = $2', [b.endpoint, who(req).id]);
    return { ok: true };
  });

  app.post('/alerts/test', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const sent = await send(o, await mine(who(req).id), siteOf(o, req.host), { title: 'Alerts are on', body: 'New enquiries will look like this', url: '/admin/enquiries' });
    if (!sent) throw new Refusal(502, 'The alert could not be sent. Turn alerts off and on again, then try once more', 'alert');
    return { sent };
  });
}

/** The address of the site, for the push services to know who is asking. */
export const siteOf = (o: { site?: string }, host: string) => o.site ?? `https://${host}`;
