import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool } from '@vercel/functions';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { migrate, openDb } from './db';
import { seed } from './seed';

/**
 * The same API as a Vercel function, beside the website (see /api/index.mjs and vercel.json). One copy
 * serves many requests; a fresh one brings the tables up to date before it answers.
 */
let app: Promise<FastifyInstance> | null = null;

async function begin(setupKey: string): Promise<FastifyInstance> {
  // Vercel lets resting connections close before it puts this to sleep: none is found broken on waking.
  const db = await openDb(attachDatabasePool);
  try {
    await migrate(db);
    await seed(db);
    // Vercel's proxy is the one hop in front, and writes the visitor's address itself.
    const made = await buildApp({ db, now: Date.now, secure: true, setupKey, proxy: true, site: process.env.SITE });
    await made.ready();
    return made;
  } catch (e) {
    await db.close().catch(() => {});
    throw e;
  }
}

const say = (res: ServerResponse, error: string, code: string) => {
  res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error, code }));
};

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // Without a key, whoever came first could make themselves the Owner: so nothing starts until both are there.
  const setupKey = process.env.SETUP_KEY;
  if (!process.env.DATABASE_URL || !setupKey) return say(res, `Still to be set on the host: ${[!process.env.DATABASE_URL && 'DATABASE_URL', !setupKey && 'SETUP_KEY'].filter(Boolean).join(' and ')}`, 'not-connected');
  try {
    const ready = await (app ??= begin(setupKey));
    ready.server.emit('request', req, res);
  } catch (e) {
    app = null; // The next request tries again.
    console.error('The API could not start:', (e as Error).message);
    say(res, 'The server can’t be reached. Please try again in a moment', 'offline');
  }
}
