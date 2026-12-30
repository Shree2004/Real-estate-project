import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import handler from '../src/vercel';

test('on Vercel, says what is still to be set until the database and the key are there', async () => {
  const kept = { url: process.env.DATABASE_URL, key: process.env.SETUP_KEY };
  delete process.env.DATABASE_URL;
  delete process.env.SETUP_KEY;
  const server = createServer(handler).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const ask = async () => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/public/project`);
    return { status: r.status, body: (await r.json()) as { error: string; code: string } };
  };
  try {
    assert.deepEqual(await ask(), { status: 503, body: { error: 'Still to be set on the host: DATABASE_URL and SETUP_KEY', code: 'not-connected' } });
    // A database without a key: still closed, or anyone could make themselves the Owner.
    process.env.DATABASE_URL = 'postgres://nobody@127.0.0.1:1/none';
    assert.equal((await ask()).body.error, 'Still to be set on the host: SETUP_KEY');
    // Both, but the database does not answer: no crash, and nothing about it in the answer.
    process.env.SETUP_KEY = 'the-key-of-the-tests';
    assert.deepEqual(await ask(), { status: 503, body: { error: 'The server can’t be reached. Please try again in a moment', code: 'offline' } });
  } finally {
    server.close();
    for (const [name, v] of [['DATABASE_URL', kept.url], ['SETUP_KEY', kept.key]] as const) if (v === undefined) delete process.env[name];
      else process.env[name] = v;
  }
});
