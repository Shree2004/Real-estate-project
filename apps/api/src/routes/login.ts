import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { STRICT_PASSWORDS, type Role } from '@re/shared';
import type { Db } from '../db';
import { log, parse, Refusal, who, type Me, type Tools } from '../core';
import { checkPassword, hashPassword, hashToken, matchCode, newSecret, newSpares, newToken, same, weakPassword } from '../security';

export const COOKIE = 're_admin';
const LONGEST = 12 * 3600e3;
/** On a shared computer. */
const IDLE = 30;
const TRIES = 5;
const WAIT = 15 * 60e3;
export const LINK_DAYS = 7;

interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  password_hash: string | null;
  totp_secret: string | null;
  totp_on: boolean;
  totp_step: number;
  spare_codes: string[];
  failed: number;
  locked_until: Date | null;
}

export const email = z.string('Please enter an email').trim().toLowerCase().pipe(z.email('Please check the email').max(200));
export const personName = z.string('Please enter a name').trim().min(1, 'Please enter a name').max(80, 'That name is too long');
const password = z.string('Please enter a password').min(1, 'Please enter a password').max(500);

/** Who a login cookie belongs to, if it still counts. */
export async function session(db: Db, token: string, now: number): Promise<Me | null> {
  const hash = hashToken(token);
  const [s] = await db.query<{ id: string; name: string; email: string; role: Role; code: boolean; expires_at: Date; last_seen: Date; idle_minutes: number | null }>(
    `select u.id, u.name, u.email, u.role, u.totp_on as code, s.expires_at, s.last_seen, s.idle_minutes
     from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and u.active`,
    [hash],
  );
  if (!s) return null;
  if (now > s.expires_at.getTime() || (s.idle_minutes && now > s.last_seen.getTime() + s.idle_minutes * 60e3)) {
    await db.query('delete from sessions where token_hash = $1', [hash]);
    return null;
  }
  if (now - s.last_seen.getTime() > 60e3) await db.query('update sessions set last_seen = $2 where token_hash = $1', [hash, new Date(now)]);
  return { id: s.id, name: s.name, email: s.email, role: s.role, code: s.code, session: hash };
}

/** A link with which someone sets their own password; making one spends the earlier ones. */
export async function passwordLink(db: Db, userId: string, now: number): Promise<string> {
  const token = newToken();
  await db.query('delete from password_links where user_id = $1 or expires_at < $2', [userId, new Date(now)]);
  await db.query('insert into password_links (token_hash, user_id, expires_at) values ($1, $2, $3)', [hashToken(token), userId, new Date(now + LINK_DAYS * 864e5)]);
  return token;
}

export function loginRoutes(app: FastifyInstance, { db, now, secure, setupKey }: Tools) {
  const cookie = { path: '/api', httpOnly: true, sameSite: 'strict', secure } as const;
  // Always online, where anyone can come to the login.
  const strict = STRICT_PASSWORDS || secure;
  const few = { rateLimit: { max: 20, timeWindow: '5 minutes' } };
  // Tries at emails nobody has are counted too, so that both look alike from outside.
  const strangers = new Map<string, { failed: number; until: number }>();

  const enter = async (reply: FastifyReply, u: Pick<User, 'id' | 'name'>, shared: boolean) => {
    const token = newToken();
    const at = now();
    await db.query('delete from sessions where expires_at < $1', [new Date(at)]);
    await db.query('insert into sessions (token_hash, user_id, created_at, last_seen, expires_at, idle_minutes) values ($1, $2, $3, $3, $4, $5)', [hashToken(token), u.id, new Date(at), new Date(at + LONGEST), shared ? IDLE : null]);
    await db.query('update users set last_login = $2, failed = 0, locked_until = null where id = $1', [u.id, new Date(at)]);
    await log(db, u, { action: 'logged in', kind: 'login' });
    // On a shared computer the cookie also goes when the browser closes.
    reply.setCookie(COOKIE, token, shared ? cookie : { ...cookie, maxAge: LONGEST / 1000 });
  };
  const show = (me: Me | null) => me && { id: me.id, name: me.name, email: me.email, role: me.role, code: me.code, needsCode: me.role === 'owner' && !me.code };
  const shownAfter = async (id: string) => {
    const [u] = await db.query<User>('select * from users where id = $1', [id]);
    return { me: show({ ...u, code: u.totp_on, session: '' }) };
  };
  const nobodyYet = async (t: Db = db) => !(await t.query('select 1 from users limit 1')).length;

  /** What the panel should open with: the first set-up, the login, or itself. */
  app.get('/start', { config: { open: true } }, async (req) => ({ me: show(req.me), setup: !req.me && (await nobodyYet()), key: !!setupKey, strict }));

  /** Only while there is nobody: the first Owner. */
  app.post('/setup', { config: { open: true, ...few } }, async (req, reply) => {
    const b = parse(z.object({ name: personName, email, password, key: z.string().optional() }), req.body);
    if (setupKey && !same(b.key ?? '', setupKey)) throw new Refusal(403, 'That set-up key is not right', 'key', { field: 'key' });
    const weak = weakPassword(b.password, [b.email.split('@')[0], ...b.name.split(/\s+/)], strict);
    if (weak) throw new Refusal(400, weak, 'invalid', { field: 'password' });
    const hash = await hashPassword(b.password);
    const user = await db.tx(async (t) => {
      await t.run('lock table users in exclusive mode');
      if (!(await nobodyYet(t))) throw new Refusal(409, 'The first Owner has already been made. Please log in');
      const [u] = await t.query<User>("insert into users (email, name, role, password_hash) values ($1, $2, 'owner', $3) returning *", [b.email, b.name, hash]);
      await log(t, u, { action: 'set up the panel', kind: 'person', subject: u.name });
      return u;
    });
    await enter(reply, user, false);
    return shownAfter(user.id);
  });

  app.post('/login', { config: { open: true, ...few } }, async (req, reply) => {
    const b = parse(z.object({ email, password, code: z.string().trim().max(20).optional(), shared: z.boolean().default(false) }), req.body);
    const wait = new Refusal(429, 'Too many wrong tries. Please wait 15 minutes and try again', 'locked');
    const wrong = new Refusal(401, 'That email and password do not match', 'wrong');
    const [u] = await db.query<User>('select * from users where email = $1', [b.email]);
    const stranger = strangers.get(b.email);
    if ((u?.locked_until?.getTime() ?? stranger?.until ?? 0) > now()) throw wait;

    /** Counts a wrong try; the fifth closes the login for a while. */
    const miss = async (say: Refusal): Promise<never> => {
      const until = new Date(now() + WAIT);
      if (!u) {
        if (strangers.size > 5000) strangers.clear();
        const failed = (stranger && stranger.until === 0 ? stranger.failed : 0) + 1;
        strangers.set(b.email, failed >= TRIES ? { failed: 0, until: until.getTime() } : { failed, until: 0 });
        throw failed >= TRIES ? wait : say;
      }
      const [{ locked }] = await db.query<{ locked: boolean }>(
        `update users set failed = case when failed + 1 >= $2 then 0 else failed + 1 end, locked_until = case when failed + 1 >= $2 then $3 else locked_until end
         where id = $1 returning coalesce(locked_until = $3, false) as locked`,
        [u.id, TRIES, until],
      );
      if (!locked) throw say;
      await log(db, { id: null, name: 'The panel' }, { action: 'closed the login for 15 minutes after 5 wrong tries', kind: 'login', subject: u.name });
      throw wait;
    };

    if (!(await checkPassword(b.password, u?.password_hash)) || !u.active) return miss(wrong);
    if (u.totp_on) {
      if (!b.code) return { needs: 'code' };
      const typed = b.code.toLowerCase().replace(/\s/g, '');
      const step = matchCode(u.totp_secret!, typed, now(), u.totp_step);
      // "where" again, so that a code can't be used twice at the same moment.
      const used = step === null ? await db.query('update users set spare_codes = spare_codes - $2::text where id = $1 and spare_codes ? $2::text returning id', [u.id, hashToken(typed)]) : await db.query('update users set totp_step = $2 where id = $1 and totp_step < $2 returning id', [u.id, step]);
      if (!used.length) return miss(new Refusal(401, 'That code is not right. Please try the one showing now', 'code', { field: 'code' }));
      if (step === null) await log(db, u, { action: 'used a spare code', kind: 'login' });
    }
    await enter(reply, u, b.shared);
    return shownAfter(u.id);
  });

  app.post('/logout', { config: { early: true } }, async (req, reply) => {
    await db.query('delete from sessions where token_hash = $1', [who(req).session]);
    reply.clearCookie(COOKIE, cookie);
    return { ok: true };
  });

  // ------------------------------------------------------------ a link from the Owner: choose a password

  const linked = async (token: string) => {
    const [u] = await db.query<User>('select u.* from password_links l join users u on u.id = l.user_id where l.token_hash = $1 and l.expires_at > $2 and u.active', [hashToken(token), new Date(now())]);
    if (!u) throw new Refusal(410, 'This link has been used or is too old. Please ask for a new one', 'link');
    return u;
  };
  const token = z.string().min(20).max(100);
  app.post('/join/check', { config: { open: true, ...few } }, async (req) => {
    const u = await linked(parse(z.object({ token }), req.body).token);
    return { name: u.name, email: u.email };
  });
  app.post('/join', { config: { open: true, ...few } }, async (req, reply) => {
    const b = parse(z.object({ token, password }), req.body);
    const u = await linked(b.token);
    const weak = weakPassword(b.password, [u.email.split('@')[0], ...u.name.split(/\s+/)], strict);
    if (weak) throw new Refusal(400, weak, 'invalid', { field: 'password' });
    const hash = await hashPassword(b.password);
    await db.tx(async (t) => {
      const spent = await t.query('delete from password_links where token_hash = $1 returning user_id', [hashToken(b.token)]);
      if (!spent.length) throw new Refusal(410, 'This link has been used. Please ask for a new one', 'link');
      await t.query('update users set password_hash = $2, failed = 0, locked_until = null where id = $1', [u.id, hash]);
      await t.query('delete from sessions where user_id = $1', [u.id]);
      await log(t, u, { action: 'chose a password', kind: 'person', subject: u.name });
    });
    // With a code app set up, the new password alone is not enough: they log in as usual.
    if (u.totp_on) return { me: null };
    await enter(reply, u, false);
    return shownAfter(u.id);
  });

  // ------------------------------------------------------------ one's own login

  app.post('/password', { config: { early: true, ...few } }, async (req) => {
    const me = who(req);
    const b = parse(z.object({ current: password, next: password }), req.body);
    const [u] = await db.query<User>('select * from users where id = $1', [me.id]);
    if (!(await checkPassword(b.current, u.password_hash))) throw new Refusal(400, 'That is not your current password', 'invalid', { field: 'current' });
    const weak = weakPassword(b.next, [u.email.split('@')[0], ...u.name.split(/\s+/)], strict);
    if (weak) throw new Refusal(400, weak, 'invalid', { field: 'next' });
    const hash = await hashPassword(b.next);
    await db.tx(async (t) => {
      await t.query('update users set password_hash = $2 where id = $1', [me.id, hash]);
      await t.query('delete from sessions where user_id = $1 and token_hash <> $2', [me.id, me.session]);
      await log(t, me, { action: 'changed their password', kind: 'person', subject: me.name });
    });
    return { ok: true };
  });

  /** A new secret for the code app; it counts once a code made with it has been typed in. */
  app.post('/code/start', { config: { early: true, ...few } }, async (req) => {
    const me = who(req);
    if (me.code) throw new Refusal(409, 'The code app is already set up');
    const secret = newSecret();
    await db.query('update users set totp_secret = $2 where id = $1 and not totp_on', [me.id, secret]);
    const issuer = `${(await db.query<{ name: string }>('select name from projects limit 1'))[0].name} admin`;
    return { secret, uri: `otpauth://totp/${encodeURIComponent(`${issuer}:${me.email}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}` };
  });
  app.post('/code/confirm', { config: { early: true, ...few } }, async (req) => {
    const me = who(req);
    const { code } = parse(z.object({ code: z.string().trim() }), req.body);
    const [u] = await db.query<User>('select * from users where id = $1', [me.id]);
    if (u.totp_on || !u.totp_secret) throw new Refusal(409, 'Please start again');
    const step = matchCode(u.totp_secret, code.replace(/\s/g, ''), now(), 0);
    if (step === null) throw new Refusal(400, 'That code is not right. Please try the one showing now', 'invalid', { field: 'code' });
    const spares = newSpares();
    await db.tx(async (t) => {
      await t.query('update users set totp_on = true, totp_step = $2, spare_codes = $3::jsonb where id = $1', [me.id, step, JSON.stringify(spares.map(hashToken))]);
      await log(t, me, { action: 'set up the code app', kind: 'person', subject: me.name });
    });
    return { spares };
  });
}
