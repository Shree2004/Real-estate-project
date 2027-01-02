import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { assemble, kingHeights, type AdminHome, type Alert, type CopyEffect, type CopyInfo, type Enquiry, type Role, type SiteData } from '@re/shared';
import { buildApp } from '../src/app';
import { memoryDb, migrate, openDb, type Db } from '../src/db';
import { seed } from '../src/seed';
import { codeAt, stepAt, weakPassword } from '../src/security';

// These also run where a new version is built (vercel.json), and there the real database is named in
// the settings. They must never open it.
delete process.env.DATABASE_URL;

// Made-up people, for these tests alone.
const PASS = 'Teak-Lantern-48';
const MIN = 60e3;
let clock = Date.parse('2027-01-13T06:00:00Z');
let db: Db;
let app: FastifyInstance;
const routes: { method: string; url: string; open: boolean }[] = [];
/** How often the host was told to forget its copy of the homes. */
let forgotten = 0;
const rung: { to: string; site: string; alert: Alert }[] = [];
/** What the browsers' services answer, by address. */
const answers: Record<string, number> = {};
let waiting: Promise<unknown>[] = [];
const settle = async () => void (await Promise.all(waiting.splice(0)));

class Visitor {
  cookie = '';
  async ask(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const r = await app.inject({ method: method as 'GET', url: `/api${url}`, headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...headers }, ...(body === undefined ? {} : { payload: body as object }) });
    const set = r.cookies.find((c) => c.name === 're_admin');
    if (set) this.cookie = set.value ? `re_admin=${set.value}` : '';
    const json = String(r.headers['content-type']).includes('json');
    return { status: r.statusCode, body: json ? r.json() : r.body, set, text: r.body };
  }
  get = (url: string) => this.ask('GET', url);
  post = (url: string, body: unknown = {}) => this.ask('POST', url, body);
  patch = (url: string, body: unknown) => this.ask('PATCH', url, body);
}

const owner = new Visitor();
const manager = new Visitor();
const sales = new Visitor();
const buyer = new Visitor();
let secret = '';
let spares: string[] = [];
const ids: Record<string, string> = {};
/** The next code nobody has used yet. */
const code = () => {
  clock += 30e3;
  return codeAt(secret, stepAt(clock));
};
const home = async (id: string) => ((await owner.get('/admin/homes')).body as AdminHome[]).find((h) => h.id === id)!;
const visit = (over: object = {}) => ({ name: 'Asha Test', phone: '+91 90000 00001', day: '2027-01-20', consent: true, unitId: '2801', page: '/unit/2801', ...over });

async function join_(name: string, role: Role, as: Visitor) {
  const r = await owner.post('/admin/people', { name, email: `${name.toLowerCase()}@test.invalid`, role });
  assert.equal(r.status, 200, r.text);
  ids[name] = r.body.person.id;
  const j = await as.post('/admin/join', { token: r.body.link, password: PASS });
  assert.equal(j.body.me.role, role);
  return r.body.link as string;
}

before(async () => {
  db = await memoryDb();
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db,
    now: () => clock,
    secure: true,
    setupKey: 'the-key-of-the-tests',
    limit: false,
    site: 'https://www.site.example',
    changed: async () => void forgotten++,
    later: (work) => waiting.push(work),
    push: async (to, text, { site }) => (rung.push({ to: to.endpoint, site, alert: JSON.parse(text) }), answers[to.endpoint] ?? 201),
    onRoute: (method, url, open) => routes.push({ method, url, open }),
  });
});
after(async () => {
  await settle();
  await app.close();
  await db.close();
});

describe('before anyone has a login', () => {
  test('the first Owner needs the set-up key and a password', async () => {
    assert.deepEqual((await buyer.get('/admin/start')).body, { me: null, setup: true, key: true, strict: true });
    const me = { name: 'Oona', email: 'Oona@test.invalid', password: PASS };
    assert.equal((await buyer.post('/admin/setup', me)).status, 403);
    assert.equal((await buyer.post('/admin/setup', { ...me, password: '', key: 'the-key-of-the-tests' })).status, 400);
    // Online (secure) a password must be hard to guess.
    assert.equal((await buyer.post('/admin/setup', { ...me, password: 'short', key: 'the-key-of-the-tests' })).body.error, 'Use at least 10 characters');
    const r = await owner.post('/admin/setup', { ...me, key: 'the-key-of-the-tests' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.me.needsCode, true);
    assert.ok(r.set!.httpOnly && r.set!.secure && r.set!.sameSite === 'Strict' && r.set!.path === '/api');
  });
  test('any password will do on this computer; the strict rule says why one will not', () => {
    for (const password of ['1', 'short', 'aaaaaaaaaaaaa', 'password1234', 'oona-likes-tea']) {
      assert.equal(weakPassword(password, ['oona']), null, password);
      assert.ok(weakPassword(password, ['oona'], true), password);
    }
    assert.equal(weakPassword(PASS, ['oona'], true), null);
  });
  test('nobody can do that a second time', async () => {
    assert.equal((await buyer.post('/admin/setup', { name: 'Eve', email: 'eve@test.invalid', password: PASS, key: 'the-key-of-the-tests' })).status, 409);
    assert.equal((await buyer.get('/admin/start')).body.setup, false);
  });
  test('an Owner sees nothing until the code app is set up', async () => {
    assert.equal((await owner.get('/admin/homes')).body.code, 'setup-code');
    secret = (await owner.post('/admin/code/start')).body.secret;
    assert.equal((await owner.post('/admin/code/confirm', { code: '000000' })).status, 400);
    const r = await owner.post('/admin/code/confirm', { code: code() });
    spares = r.body.spares;
    assert.equal(spares.length, 10);
    assert.equal((await owner.get('/admin/homes')).body.length, 222);
  });
  test('people join by a link that works once', async () => {
    const link = await join_('Mira', 'manager', manager);
    await join_('Sam', 'sales', sales);
    assert.equal((await buyer.post('/admin/join', { token: link, password: PASS })).status, 410);
  });
});

describe('getting in', () => {
  test('every address of the panel is closed without a login', async () => {
    const closed = routes.filter((r) => r.url.startsWith('/api/admin') && !r.open && r.method !== 'HEAD');
    assert.ok(closed.length >= 25, String(closed.length));
    for (const r of closed) {
      const got = await buyer.ask(r.method, r.url.slice(4).replace(':id', '1'), r.method === 'GET' ? undefined : {});
      assert.equal(got.status, 401, `${r.method} ${r.url}`);
    }
    const open = routes.filter((r) => r.url.startsWith('/api/admin') && r.open && r.method !== 'HEAD').map((r) => r.url.slice(10));
    assert.deepEqual(open.sort(), ['/join', '/join/check', '/login', '/setup', '/start']);
  });
  test('password and code, each code once', async () => {
    const v = new Visitor();
    const me = { email: 'oona@test.invalid', password: PASS };
    assert.deepEqual((await v.post('/admin/login', me)).body, { needs: 'code' });
    assert.equal((await v.get('/admin/homes')).status, 401);
    const c = code();
    assert.equal((await v.post('/admin/login', { ...me, code: c })).status, 200);
    assert.equal((await v.post('/admin/login', { ...me, code: c })).status, 401);
    assert.equal((await v.post('/admin/login', { ...me, code: spares[0] })).status, 200);
    assert.equal((await v.post('/admin/login', { ...me, code: spares[0] })).status, 401);
  });
  test('five wrong tries close it for 15 minutes, known email or not', async () => {
    for (const email of ['sam@test.invalid', 'nobody@test.invalid']) {
      const said = [];
      for (let i = 0; i < 6; i++) said.push((await buyer.post('/admin/login', { email, password: 'wrong' })).status);
      assert.deepEqual(said, [401, 401, 401, 401, 429, 429], email);
    }
    assert.equal((await buyer.post('/admin/login', { email: 'sam@test.invalid', password: PASS })).status, 429);
    clock += 16 * MIN;
    assert.equal((await sales.post('/admin/login', { email: 'sam@test.invalid', password: PASS })).status, 200);
  });
  test('a shared computer logs out after 30 minutes, any other after 12 hours', async () => {
    const v = new Visitor();
    const r = await v.post('/admin/login', { email: 'mira@test.invalid', password: PASS, shared: true });
    assert.equal(r.set!.maxAge, undefined);
    clock += 29 * MIN;
    assert.equal((await v.get('/admin/homes')).status, 200);
    clock += 31 * MIN;
    assert.equal((await v.get('/admin/homes')).status, 401);
    const w = new Visitor();
    await w.post('/admin/login', { email: 'mira@test.invalid', password: PASS });
    clock += 11 * 60 * MIN;
    assert.equal((await w.get('/admin/homes')).status, 200);
    clock += 2 * 60 * MIN;
    assert.equal((await w.get('/admin/homes')).status, 401);
    // Everyone back in for the rest of the tests.
    await owner.post('/admin/login', { email: 'oona@test.invalid', password: PASS, code: code() });
    await manager.post('/admin/login', { email: 'mira@test.invalid', password: PASS });
    await sales.post('/admin/login', { email: 'sam@test.invalid', password: PASS });
  });
  test('a change sent from another site is refused', async () => {
    assert.equal((await owner.ask('POST', '/admin/logout', {}, { origin: 'https://elsewhere.example', host: 'site.example' })).status, 403);
    // (400: heard, and wrong for what it says. The website's own address may ask, wherever the API is.)
    assert.equal((await owner.ask('POST', '/admin/password', {}, { origin: 'https://www.site.example', host: 'api.example' })).status, 400);
    assert.equal((await owner.ask('POST', '/admin/people', undefined, { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await owner.get('/admin/homes')).status, 200);
  });
  test('a new password ends the other logins', async () => {
    const other = new Visitor();
    await other.post('/admin/login', { email: 'mira@test.invalid', password: PASS });
    assert.equal((await manager.post('/admin/password', { current: 'wrong', next: 'Cedar-Harbour-77' })).status, 400);
    assert.equal((await manager.post('/admin/password', { current: PASS, next: '7' })).status, 400);
    assert.equal((await manager.post('/admin/password', { current: PASS, next: 'Cedar-Harbour-77' })).status, 200);
    assert.equal((await other.get('/admin/homes')).status, 401);
    assert.equal((await manager.get('/admin/homes')).status, 200);
  });
});

describe('homes', () => {
  test('a price is changed once, and logged', async () => {
    const h = await home('2801');
    const r = await manager.patch('/admin/homes/2801', { version: h.version, changes: { price: 17500000, gstPercent: 5, rooms: { Living: [156, 200] } } });
    assert.equal(r.body.price, 17500000);
    assert.equal(r.body.version, h.version + 1);
    const again = await owner.patch('/admin/homes/2801', { version: h.version, changes: { price: 1 } });
    assert.equal(again.status, 409);
    assert.equal(again.body.homes[0].price, 17500000);
    const [last] = (await sales.get('/admin/homes/2801/history')).body;
    assert.deepEqual([last.by, last.before.price, last.after.price], ['Mira', h.price, 17500000]);
    // Saving the same again changes nothing.
    assert.equal((await manager.patch('/admin/homes/2801', { version: r.body.version, changes: { price: 17500000, rooms: { Living: [156, 200] } } })).body.version, r.body.version);
  });
  test('what makes no sense is refused', async () => {
    const { version } = await home('2801');
    for (const changes of [{ price: -5 }, { price: 1.5 }, { price: null }, { status: 'gone' }, { gstPercent: 80 }, { possession: '2027-02-31' }, { id: 'x' }, { version: 9 }, { rooms: { Living: [0, 4] } }])
      assert.equal((await owner.patch('/admin/homes/2801', { version, changes })).status, 400, JSON.stringify(changes));
    assert.equal((await owner.patch('/admin/homes/9999', { version: 1, changes: {} })).status, 404);
  });
  test('Sales: open, on hold and sold, but no prices', async () => {
    const h = await home('2802');
    const r = await sales.patch('/admin/homes/2802', { version: h.version, changes: { status: 'hold', statusNote: 'For the Test family' } });
    assert.equal(r.body.status, 'hold');
    assert.equal((await sales.patch('/admin/homes/2802', { version: r.body.version, changes: { price: 1000 } })).status, 403);
    assert.equal((await sales.post('/admin/homes/many', { items: [{ id: '2802', version: r.body.version, changes: { price: 1000 } }] })).status, 403);
    const sold = await sales.patch('/admin/homes/2802', { version: r.body.version, changes: { status: 'sold' } });
    assert.equal(sold.body.statusNote, 'For the Test family');
    const open = await sales.patch('/admin/homes/2802', { version: sold.body.version, changes: { status: 'available' } });
    assert.equal(open.body.statusNote, null);
    assert.ok(!(await owner.get('/admin/activity')).text.includes('Test family'), 'the log names no buyer');
  });
  test('many at once: all or none', async () => {
    const [a, b] = [await home('501'), await home('502')];
    const items = [a, b].map((h) => ({ id: h.id, version: h.version, changes: { price: h.price + 100000 } }));
    const bad = await manager.post('/admin/homes/many', { items: [items[0], { ...items[1], version: b.version + 1 }] });
    assert.equal(bad.status, 409);
    assert.equal((await home('501')).price, a.price);
    assert.equal((await manager.post('/admin/homes/many', { items })).body.length, 2);
    assert.equal((await home('502')).price, b.price + 100000);
  });
  test('one wrong home among many is named', async () => {
    const [a, b] = [await home('501'), await home('502')];
    const r = await manager.post('/admin/homes/many', { items: [{ id: a.id, version: a.version, changes: { price: a.price + 1000 } }, { id: b.id, version: b.version, changes: { price: 0 } }] });
    assert.deepEqual([r.status, r.body.error], [400, 'Home 502: Please enter a price']);
    assert.equal((await home('501')).price, a.price);
  });
  test('what a database cannot keep is refused in words, not with a failure', async () => {
    const h = await home('503');
    for (const changes of [{ notes: 'a\u0000b' }, { furnishing: '\ud800' }, { possession: '0020-01-05' }, { possession: '0000-01-01' }]) {
      const r = await owner.patch('/admin/homes/503', { version: h.version, changes });
      assert.equal(r.status, 400, JSON.stringify(changes));
      assert.match(r.body.error, /can’t be saved|check the year/);
    }
    assert.equal((await buyer.post('/public/enquiries', visit({ name: 'a\u0000b' }))).status, 400);
    assert.equal((await home('503')).version, h.version);
  });
  test('a type’s area reaches its homes on the site, except where a home has its own', async () => {
    const type = (await owner.get('/admin/types')).body.find((t: { id: string }) => t.id === 'ut-3bhk');
    assert.equal((await sales.patch('/admin/types/ut-3bhk', { version: type.version, changes: { carpetArea: 1100 } })).status, 403);
    assert.equal((await manager.patch('/admin/types/ut-3bhk', { version: type.version, changes: { carpetArea: 1100 } })).status, 200);
    const h = await home('3001');
    await manager.patch('/admin/homes/3001', { version: h.version, changes: { carpetArea: 1150 } });
    const data = (await buyer.get('/public/project')).body as SiteData;
    assert.equal(data.types.find((t) => t.id === 'ut-3bhk')!.carpetArea, 1100);
    assert.equal(data.units.find((u) => u.id === '3001')!.carpetArea, 1150);
  });
});

describe('the website', () => {
  test('gets every home, never the price of a sold one, nor anything private', async () => {
    const h = await home('2803');
    await owner.patch('/admin/homes/2803', { version: h.version, changes: { status: 'sold', statusNote: 'Buyer Name', notes: 'Secret note', parkingCharge: 777777 } });
    const r = await buyer.get('/public/project');
    const data = r.body as SiteData;
    assert.equal(data.units.length, 222);
    for (const u of data.units) assert.equal(u.price === null, u.status === 'sold', u.id);
    assert.equal(data.units.find((u) => u.id === '2803')!.status, 'sold');
    for (const secret of ['Buyer Name', 'Secret note', '777777', '@test.invalid', 'version']) assert.ok(!r.text.includes(secret), secret);
  });
  test('the host may keep it, and forgets it with every change that shows, before the answer', async () => {
    const { headers } = await app.inject({ url: '/api/public/project' });
    assert.deepEqual([headers['cache-control'], headers['vercel-cache-tag'], headers['set-cookie']], ['no-cache', 'project', undefined]);
    assert.match(String(headers['vercel-cdn-cache-control']), /s-maxage=3600.*stale-if-error/);
    const told = async (work: () => Promise<{ status: number }>) => {
      const [n, { status }] = [forgotten, await work()];
      return [status, forgotten - n];
    };
    const h = await home('601');
    const changes = { status: h.status === 'sold' ? 'hold' : 'sold' };
    assert.deepEqual(await told(() => sales.patch('/admin/homes/601', { version: h.version, changes })), [200, 1]);
    assert.deepEqual(await told(() => sales.patch('/admin/homes/601', { version: h.version, changes })), [409, 0]);
    assert.deepEqual(await told(() => manager.post('/admin/homes/many', { items: [{ id: '601', version: h.version + 1, changes: { status: h.status } }] })), [200, 1]);
    const { details } = (await owner.get('/admin/base')).body;
    assert.deepEqual(await told(() => owner.patch('/admin/details', { version: details.version, changes: {} })), [200, 1]);
    const [type] = (await owner.get('/admin/types')).body;
    assert.deepEqual(await told(() => owner.patch(`/admin/types/${type.id}`, { version: type.version, changes: {} })), [200, 1]);
    assert.deepEqual(await told(() => owner.get('/admin/homes')), [200, 0]);
  });
  test('looks as before once put together', () => {
    const p = kingHeights;
    const same = assemble(p, {
      details: { name: p.name, tagline: p.tagline, city: p.city, wordmark: p.branding.wordmark, address: p.location!.address, nearby: p.location!.nearby, amenities: p.amenities!, ...p.contact, reraNo: p.reraNo, reraAuthority: p.reraAuthority ?? '', reraUrl: p.reraUrl ?? '', demo: !!p.demo },
      types: p.unitTypes,
      units: p.units,
    });
    // (An imaginary project has no regulator to name.)
    assert.deepEqual(same, { reraAuthority: undefined, reraUrl: undefined, ...p });
  });
  test('the settings reach it, and only an Owner changes them', async () => {
    const { details } = (await owner.get('/admin/base')).body;
    assert.equal((await manager.patch('/admin/details', { version: details.version, changes: { phone: '+91 90000 11111' } })).status, 403);
    assert.equal((await owner.patch('/admin/details', { version: details.version, changes: { reraUrl: 'javascript:alert(1)' } })).status, 400);
    assert.equal((await owner.patch('/admin/details', { version: details.version, changes: { phone: '+91 90000 11111', nearby: [{ name: 'A school', kind: 'School', minutes: 4 }] } })).status, 200);
    const d = (await buyer.get('/public/project')).body.details;
    assert.deepEqual([d.phone, d.nearby.length, d.version], ['+91 90000 11111', 1, undefined]);
  });
});

describe('enquiries', () => {
  const list = async (v: Visitor) => (await v.get('/admin/enquiries')).body as Enquiry[];
  test('Book a visit is kept, with what was agreed to', async () => {
    assert.equal((await buyer.post('/public/enquiries', visit())).status, 200);
    await buyer.post('/public/enquiries', visit());
    const all = await list(owner);
    assert.equal(all.length, 1, 'a double tap is one enquiry');
    assert.deepEqual([all[0].name, all[0].visitDay, all[0].unitId, all[0].stage], ['Asha Test', '2027-01-20', '2801', 'new']);
    assert.equal((await owner.get('/admin/enquiries/new')).body.count, 1);
    assert.match((await owner.get(`/admin/enquiries/${all[0].id}`)).body.consent.text, /may call, text or WhatsApp me/);
  });
  test('no consent, no name, a wrong phone or day: refused in words', async () => {
    for (const [over, says] of [[{ consent: false }, /tick/], [{ name: ' ' }, /name/], [{ phone: '12' }, /phone/], [{ day: '2020-01-01' }, /day/], [{ day: 'soon' }, /date/]] as [object, RegExp][]) {
      const r = await buyer.post('/public/enquiries', visit(over));
      assert.equal(r.status, 400);
      assert.match(r.body.error, says);
    }
    await buyer.post('/public/enquiries', visit({ phone: '9000000009', website: 'http://spam.example' }));
    assert.equal((await list(owner)).length, 1, 'the hidden field stops programs');
  });
  test('Sales take one, and then the others in Sales no longer see it', async () => {
    clock += 6 * MIN;
    await buyer.post('/public/enquiries', visit({ unitId: null, name: 'Asha T' }));
    await buyer.post('/public/enquiries', visit({ phone: '9000000002', name: 'Ravi Test', unitId: 'nowhere' }));
    const [ravi, asha2, asha] = await list(sales);
    assert.deepEqual([ravi.name, ravi.unitId, asha2.times, asha.times], ['Ravi Test', null, 2, 2]);
    assert.equal((await sales.patch(`/admin/enquiries/${ravi.id}`, { version: ravi.version, changes: { assignedTo: ids.Mira } })).status, 403);
    assert.equal((await sales.patch(`/admin/enquiries/${ravi.id}`, { version: ravi.version, changes: { assignedTo: ids.Sam, stage: 'visit', visitTime: '11:30' } })).status, 200);
    assert.equal((await manager.patch(`/admin/enquiries/${asha.id}`, { version: asha.version, changes: { assignedTo: ids.Mira } })).status, 200);
    assert.deepEqual((await list(sales)).map((e) => e.id), [ravi.id, asha2.id]);
    assert.equal((await sales.get(`/admin/enquiries/${asha.id}`)).status, 404);
    assert.equal((await sales.post(`/admin/enquiries/${asha.id}/notes`, { kind: 'note', body: 'x' })).status, 404);
    assert.equal((await sales.get(`/admin/enquiries/${asha2.id}`)).body.others.length, 0);
    assert.equal((await list(manager)).length, 3);
  });
  test('a home taken off an enquiry leaves none, and a half-typed year is refused', async () => {
    const e = (await list(owner)).find((x) => x.name === 'Asha Test')!;
    const off = await owner.patch(`/admin/enquiries/${e.id}`, { version: e.version, changes: { unitId: ' ' } });
    assert.deepEqual([off.status, off.body.unitId], [200, null]);
    assert.equal((await owner.patch(`/admin/enquiries/${e.id}`, { version: off.body.version, changes: { followUp: '0020-01-05' } })).body.error, 'Please check the year');
    assert.equal((await owner.patch(`/admin/enquiries/${e.id}`, { version: off.body.version, changes: { unitId: '2801' } })).body.unitId, '2801');
  });
  test('a call moves a new enquiry on', async () => {
    const e = (await list(sales)).find((x) => x.stage === 'new')!;
    const r = await sales.post(`/admin/enquiries/${e.id}/notes`, { kind: 'call', body: 'Will come with family' });
    assert.deepEqual([r.body.enquiry.stage, r.body.note.by], ['called', 'Sam']);
  });
  test('the dashboard counts by week and lists what waits', async () => {
    clock += 26 * 60 * MIN;
    await owner.post('/admin/login', { email: 'oona@test.invalid', password: PASS, code: code() });
    await manager.post('/admin/login', { email: 'mira@test.invalid', password: 'Cedar-Harbour-77' });
    await sales.post('/admin/login', { email: 'sam@test.invalid', password: PASS });
    const d = (await owner.get('/admin/dashboard')).body;
    assert.equal(d.weeks.reduce((n: number, w: { count: number }) => n + w.count, 0), 3);
    assert.equal(new Date(d.weeks[0].week).getUTCDay(), 1);
    for (const s of ['new', 'booked', 'lost']) assert.equal(d.weeks.reduce((n: number, w: Record<string, number>) => n + w[s], 0), d.stages.find((x: { stage: string }) => x.stage === s)?.count ?? 0, s);
    assert.deepEqual(d.due.map((e: Enquiry) => e.name), ['Asha Test'], 'new for more than a day');
    assert.ok(d.latest.length > 0);
  });
  test('downloads are for Owner and Manager, are logged, and hold no formulas', async () => {
    await buyer.post('/public/enquiries', visit({ name: '=HYPERLINK("http://bad.example")', phone: '9000000003' }));
    assert.equal((await sales.get('/admin/enquiries.csv')).status, 403);
    assert.equal((await sales.get('/admin/homes.csv')).status, 403);
    const csv = (await manager.get('/admin/enquiries.csv')).text;
    assert.ok(csv.includes(`"'=HYPERLINK(`) && csv.includes('90000 00003'), csv);
    assert.equal((await manager.get('/admin/homes.csv')).text.trim().split('\r\n').length, 223);
    const log = (await owner.get('/admin/activity?kind=export')).body;
    assert.deepEqual(log.map((l: { action: string }) => l.action), ['downloaded the homes', 'downloaded the enquiries']);
  });
  test('erasing takes every trace of the person, in all their enquiries', async () => {
    const e = (await list(owner)).find((x) => x.name === 'Asha Test')!;
    assert.equal((await sales.post(`/admin/enquiries/${e.id}/erase`)).status, 403);
    assert.equal((await owner.post(`/admin/enquiries/${e.id}/erase`)).body.erased, 2);
    for (const table of ['enquiries', 'enquiry_notes', 'activity']) assert.ok(!/Asha|0000 00001|with family/.test(JSON.stringify(await db.query(`select * from ${table}`))), table);
  });
});

describe('written in by the team', () => {
  const walkIn = (over: object = {}) => ({ name: 'Nila Test', phone: '90000 00077', source: 'walkin', unitId: '2801', visitDay: null, note: 'Wants a high floor', agreed: true, ...over });
  test('a walk-in goes to whoever writes them in, with how they came and what they said yes to', async () => {
    const r = await sales.post('/admin/enquiries', walkIn());
    assert.deepEqual([r.status, r.body.source, r.body.stage, r.body.assignedTo, r.body.unitId], [200, 'walkin', 'visited', ids.Sam, '2801']);
    assert.ok(r.body.lastContactAt);
    const full = (await owner.get(`/admin/enquiries/${r.body.id}`)).body;
    assert.match(full.consent.text, /^Said to Sam: .* may call, text or WhatsApp me about /);
    assert.deepEqual([full.notes[0].body, full.notes[0].by], ['Wants a high floor', 'Sam']);
    assert.ok(!(await owner.get('/admin/activity?kind=enquiry')).text.includes('Nila'), 'the log has no names');
    assert.match((await owner.get('/admin/enquiries.csv')).text, /Nila Test,90000 00077,Walk-in,/);
  });
  test('where they stand follows from how they came', async () => {
    const stage = async (over: object) => (await sales.post('/admin/enquiries', walkIn(over))).body.stage;
    assert.deepEqual([await stage({ source: 'call' }), await stage({ source: 'broker' }), await stage({ source: 'call', visitDay: '2027-02-01' })], ['called', 'new', 'visit']);
  });
  test('without a yes, a name, a real number or a real home: refused in words', async () => {
    for (const [over, says] of [[{ agreed: false }, /ask whether/], [{ name: '' }, /name/], [{ phone: '123' }, /phone/], [{ source: 'site' }, /how they came/], [{ unitId: '9999' }, /no home 9999/]] as [object, RegExp][]) {
      const r = await sales.post('/admin/enquiries', walkIn(over));
      assert.equal(r.status, 400);
      assert.match(r.body.error, says);
    }
  });
});

describe('alerts', () => {
  const browser = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });
  test('only to the services of the browser makers', async () => {
    for (const endpoint of ['https://site.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.site.example/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'nonsense'])
      assert.equal((await sales.post('/admin/alerts', { ...browser('a'), endpoint })).status, 400, endpoint);
    assert.equal((await buyer.post('/admin/alerts', browser('a'))).status, 401);
  });
  test('a new enquiry rings on every device that asked, and names nobody', async () => {
    assert.match((await sales.get('/admin/alerts')).body.key, /^[\w-]{87}$/);
    assert.equal((await sales.get('/admin/alerts')).body.key, (await owner.get('/admin/alerts')).body.key);
    await sales.post('/admin/alerts', browser('sam'));
    await sales.post('/admin/alerts', browser('sam'));
    await owner.post('/admin/alerts', browser('oona'));
    assert.deepEqual((await sales.get('/admin/alerts')).body.on, [browser('sam').endpoint]);
    rung.length = 0;
    clock += 6 * MIN;
    await buyer.post('/public/enquiries', visit({ name: 'Kiran Test', phone: '9000000055' }));
    await settle();
    assert.deepEqual(rung.map((r) => r.to.split('/').pop()).sort(), ['oona', 'sam']);
    assert.deepEqual([rung[0].alert.title, rung[0].alert.body, rung[0].site], ['New enquiry', 'Home 2801, would like to visit on Wed, 20 Jan', 'https://www.site.example']);
    assert.match(rung[0].alert.url, /^\/admin\/enquiries\/\d+$/);
    // Sent twice by a double tap: one enquiry, one alert.
    await buyer.post('/public/enquiries', visit({ name: 'Kiran Test', phone: '9000000055' }));
    await settle();
    assert.equal(rung.length, 2);
  });
  test('a device that is gone is forgotten; one that only fails today is not', async () => {
    answers[browser('sam').endpoint] = 410;
    answers[browser('oona').endpoint] = 500;
    assert.equal((await owner.post('/admin/alerts/test')).status, 502);
    assert.equal((await sales.post('/admin/alerts/test')).status, 502);
    assert.deepEqual([(await sales.get('/admin/alerts')).body.on.length, (await owner.get('/admin/alerts')).body.on.length], [0, 1]);
    for (const k of Object.keys(answers)) delete answers[k];
  });
  test('the same browser rings for whoever turned it on last, and for nobody once off', async () => {
    await sales.post('/admin/alerts', browser('oona'));
    assert.deepEqual([(await sales.get('/admin/alerts')).body.on.length, (await owner.get('/admin/alerts')).body.on.length], [1, 0]);
    await owner.post('/admin/alerts/off', { endpoint: browser('oona').endpoint });
    assert.equal((await sales.get('/admin/alerts')).body.on.length, 1, 'another person cannot turn it off');
    assert.equal((await sales.post('/admin/alerts/test')).body.sent, 1);
    await sales.post('/admin/alerts/off', { endpoint: browser('oona').endpoint });
    assert.equal((await sales.get('/admin/alerts')).body.on.length, 0);
  });
});

describe('copies', () => {
  const list = async () => (await owner.get('/admin/copies')).body as { copies: CopyInfo[]; file: string | null };
  const file = async () => (await app.inject({ url: '/api/admin/copies/file', headers: { cookie: owner.cookie } })).rawPayload.toString('base64');
  test('are for Owners', async () => {
    for (const v of [manager, sales]) for (const url of ['/admin/copies', '/admin/copies/file']) assert.equal((await v.get(url)).status, 403);
    assert.equal((await manager.post('/admin/copies/put-back', { id: 1 })).status, 403);
  });
  test('one a day, for a month', async () => {
    clock += 24 * 60 * MIN;
    await db.query('delete from copies');
    for (let i = 0; i < 3; i++) assert.deepEqual((await buyer.get('/public/daily')).body, { ok: true });
    await owner.post('/admin/login', { email: 'oona@test.invalid', password: PASS, code: code() });
    const { copies } = await list();
    assert.deepEqual([copies.length, copies[0].why, copies[0].homes], [1, 'daily', 222]);
    await db.query("insert into copies (project_id, at, day, why, homes, enquiries, body) select project_id, at - interval '40 days', day - 40, why, homes, enquiries, body from copies");
    clock += 24 * 60 * MIN;
    await buyer.get('/public/daily');
    await owner.post('/admin/login', { email: 'oona@test.invalid', password: PASS, code: code() });
    assert.equal((await list()).copies.length, 2, 'the one from 40 days ago is gone');
    // (Two days on, everyone has to log in again.)
    await manager.post('/admin/login', { email: 'mira@test.invalid', password: 'Cedar-Harbour-77' });
    await sales.post('/admin/login', { email: 'sam@test.invalid', password: PASS });
  });
  test('a mistake is undone, after a look at what that changes, and that too can be undone', async () => {
    const { id } = (await list()).copies[0];
    const [h, type, { details }] = [await home('701'), (await owner.get('/admin/types')).body[0], (await owner.get('/admin/base')).body];
    await owner.patch('/admin/homes/701', { version: h.version, changes: { price: 1000, notes: 'Oops' } });
    await owner.patch(`/admin/types/${type.id}`, { version: type.version, changes: { carpetArea: type.carpetArea + 9 } });
    await owner.patch('/admin/details', { version: details.version, changes: { tagline: 'Oops' } });
    const enquiry = ((await owner.get('/admin/enquiries')).body as Enquiry[])[0];
    await owner.post(`/admin/enquiries/${enquiry.id}/notes`, { kind: 'note', body: 'After the copy' });
    const look = (await owner.post('/admin/copies/look', { id })).body as CopyEffect;
    assert.deepEqual([look.homes, look.types, look.settings, look.enquiries], [[{ id: '701', fields: ['price', 'notes'] }], [type.name], ['tagline'], 0]);
    assert.equal((await home('701')).price, 1000, 'looking changes nothing');
    const n = forgotten;
    assert.deepEqual((await owner.post('/admin/copies/put-back', { id })).body, look);
    assert.equal(forgotten, n + 1, 'the site shows it at once');
    const back = await home('701');
    assert.deepEqual([back.price, back.notes], [h.price, h.notes]);
    assert.equal((await owner.get('/admin/base')).body.details.tagline, details.tagline);
    assert.equal((await owner.get(`/admin/enquiries/${enquiry.id}`)).body.notes[0].body, 'After the copy', 'newer work on enquiries stays');
    assert.deepEqual((await owner.get('/admin/homes/701/history')).body[0].after.price, h.price);
    const before = (await list()).copies.find((c) => c.why === 'before')!;
    await owner.post('/admin/copies/put-back', { id: before.id });
    assert.equal((await home('701')).price, 1000);
    await owner.post('/admin/copies/put-back', { id });
  });
  test('the file fills a new, empty database: homes, settings, enquiries, notes and who had them', async () => {
    const h = await home('702');
    await owner.patch('/admin/homes/702', { version: h.version, changes: { price: 12345000, status: 'hold', statusNote: 'For the Test family', rooms: { Living: [150, 200] } } });
    const body = await file();
    assert.ok((await list()).file);
    const text = JSON.stringify(JSON.parse((await import('node:zlib')).gunzipSync(Buffer.from(body, 'base64')).toString()));
    assert.ok(!/argon2|totp|token|privateKey|"password/i.test(text), 'no logins in it');
    const d = await memoryDb();
    await migrate(d);
    await seed(d);
    const other = await buildApp({ db: d, now: () => clock, secure: true, setupKey: 'the-key-of-the-tests', limit: false });
    const ask = async (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) => other.inject({ method, url: `/api/admin${url}`, headers: { cookie }, payload });
    const first = await ask('POST', '/setup', '', { name: 'Oona', email: 'oona@test.invalid', password: PASS, key: 'the-key-of-the-tests' });
    const cookie = `re_admin=${first.cookies[0].value}`;
    const { secret: own } = (await ask('POST', '/code/start', cookie)).json();
    await ask('POST', '/code/confirm', cookie, { code: codeAt(own, stepAt(clock)) });
    const r = await ask('POST', '/copies/put-back', cookie, { file: body });
    assert.equal(r.statusCode, 200, r.body);
    const strip = (rows: Record<string, unknown>[]) => rows.map(({ version: _v, updatedAt: _u, ...x }) => x);
    assert.deepEqual(strip((await ask('GET', '/homes', cookie)).json()), strip((await owner.get('/admin/homes')).body));
    const same = (rows: Enquiry[]) => rows.map(({ id: _i, version: _v, assignedTo: _a, ...e }) => e);
    assert.deepEqual(same((await ask('GET', '/enquiries', cookie)).json()), same((await owner.get('/admin/enquiries')).body));
    const notes = (on: Db) => on.query('select at, kind, body from enquiry_notes order by at, body');
    assert.deepEqual(await notes(d), await notes(db));
    // Once more: nothing comes twice. And the next enquiry gets a number of its own.
    assert.deepEqual((await ask('POST', '/copies/look', cookie, { file: body })).json(), { ...r.json(), homes: [], types: [], settings: [], enquiries: 0 });
    assert.equal((await other.inject({ method: 'POST', url: '/api/public/enquiries', payload: visit({ phone: '9000000099' }) })).statusCode, 200);
    await other.close();
    await d.close();
  });
  test('any other file is refused in words', async () => {
    for (const x of ['', 'hello', JSON.stringify({ of: 'real-estate-copy' }), '\u001f\u008bnot gzip'])
      assert.equal((await owner.post('/admin/copies/look', { file: Buffer.from(x).toString('base64') })).body.error, 'This is not a copy made by this panel, or it is damaged');
    assert.equal((await owner.post('/admin/copies/look', { id: 999999 })).status, 404);
  });
  test('someone who is erased leaves the copies too, and does not come back with them', async () => {
    const e = ((await owner.get('/admin/enquiries')).body as Enquiry[]).find((x) => x.name === 'Nila Test')!;
    await db.query('delete from copies');
    await buyer.get('/public/daily');
    const { gunzipSync } = await import('node:zlib');
    const inCopies = async () => (await db.query<{ body: Uint8Array }>('select body from copies')).map((c) => gunzipSync(c.body).toString()).join();
    assert.ok((await inCopies()).includes('Nila Test') && (await inCopies()).includes('Wants a high floor'));
    await owner.post(`/admin/enquiries/${e.id}/erase`);
    const now = await inCopies();
    assert.ok(!/Nila|90000 00077|high floor/.test(now) && now.includes('Kiran Test'), 'only that person');
    const { id } = (await list()).copies[0];
    await owner.post('/admin/copies/put-back', { id });
    assert.ok(!(await owner.get('/admin/enquiries')).text.includes('Nila'));
  });
});

describe('people and the log', () => {
  test('only an Owner sees them', async () => {
    for (const v of [manager, sales]) for (const url of ['/admin/people', '/admin/activity']) assert.equal((await v.get(url)).status, 403);
    assert.ok(!(await owner.get('/admin/people')).text.match(/argon2|secret|token/i));
  });
  test('someone switched off is out at once', async () => {
    const mine = (await owner.get('/admin/start')).body.me.id;
    assert.equal((await owner.patch(`/admin/people/${mine}`, { role: 'sales' })).status, 409);
    assert.equal((await owner.patch(`/admin/people/${mine}`, { active: false })).status, 409);
    assert.equal((await owner.patch(`/admin/people/${ids.Sam}`, { active: false })).body.active, false);
    assert.equal((await sales.get('/admin/homes')).status, 401);
    assert.equal((await sales.post('/admin/login', { email: 'sam@test.invalid', password: PASS })).status, 401);
    assert.equal((await db.query('select 1 from enquiries where assigned_to = $1', [ids.Sam])).length, 0);
  });
  test('the log cannot be changed', async () => {
    await assert.rejects(db.query('update activity set user_name = $1', ['x']), /cannot be changed/);
    await assert.rejects(db.query('delete from activity'), /cannot be changed/);
    const found = (await owner.get('/admin/activity?find=2801&kind=home')).body;
    assert.ok(found.length > 0 && found.every((l: { subject: string }) => l.subject === '2801'));
  });
});

test('the data is still there after a restart, and two programs cannot open it at once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 're-api-'));
  process.env.DATA_DIR = join(dir, 'db');
  try {
    const a = await openDb();
    await migrate(a);
    await seed(a);
    await a.query("update units set price = 123 where id = '101'");
    await a.close();
    const b = await openDb();
    await migrate(b);
    await seed(b);
    assert.deepEqual(await b.query("select price from units where id = '101'"), [{ price: 123 }]);
    assert.equal((await b.query('select 1 from units')).length, 222);
    await b.close();
    // Held by a program that is still running (here, the one that started this), then by one long gone.
    writeFileSync(join(dir, 'db.lock'), String(process.ppid));
    await assert.rejects(openDb(), /already open in another program/);
    writeFileSync(join(dir, 'db.lock'), '999999999');
    await (await openDb()).close();
  } finally {
    delete process.env.DATA_DIR;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a database from before King Heights takes the new words, and keeps what was typed in Settings', async () => {
  const d = await memoryDb();
  await migrate(d);
  await seed(d);
  const update = readFileSync(new URL('../migrations/002_king_heights.sql', import.meta.url), 'utf8');
  const row = async () => (await d.query('select slug, name, tagline, city, address, rera_no, rera_authority, rera_url, nearby, wordmark, phone from projects'))[0];
  const fresh = await row();
  const names = ['Golf Course Extension Road', 'Sector 55–56 Rapid Metro', 'Cyber City', 'Artemis Hospital', 'Pathways School', 'Ambience Mall', 'IGI Airport T3'];
  const old = async (over: { city?: string; nearby?: object[] } = {}) =>
    d.query(
      `update projects set slug = 'aravali-crest', name = 'Aravali Crest', tagline = 'Residences above the ridge', city = $1, address = 'Sector 65, Golf Course Extension Road, Gurugram',
         rera_no = 'DEMO-RERA-0000 (placeholder)', rera_authority = 'Haryana Real Estate Regulatory Authority, Gurugram', rera_url = 'https://haryanarera.gov.in', nearby = $2::jsonb`,
      [over.city ?? 'Gurugram', JSON.stringify(over.nearby ?? names.map((name) => ({ name, kind: 'x', minutes: 1 })))],
    );
  await old();
  await d.tx((t) => t.run(update));
  // The same words a new database starts with, place by place.
  assert.deepEqual(await row(), fresh);
  assert.equal((await d.query('select 1 from units')).length, 222);

  const mine = { name: 'My own café', kind: 'Shopping', minutes: 4 };
  await old({ city: 'Typed by hand', nearby: [mine, { name: 'Cyber City', kind: 'Offices', minutes: 22 }] });
  await d.tx((t) => t.run(update));
  const kept = await row();
  assert.deepEqual([kept.city, kept.name, kept.nearby], ['Typed by hand', 'King Heights', [mine, { name: 'Harbour Quarter', kind: 'Offices', minutes: 18 }]]);
  await d.close();
});
