import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool, dangerouslyDeleteByTag, waitUntil } from '@vercel/functions';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { migrate, openDb } from './db';
import { SHOWN } from './routes/public';
import { seed } from './seed';

/**
 * The same API as a Vercel function, beside the website (see /api/index.mjs and vercel.json). One copy
 * serves many requests; a fresh one brings the tables up to date before it answers.
 */
let app: Promise<FastifyInstance> | null = null;

/** Vercel forgets the copy of the homes it answers visitors with. Tried again once; it lasts an hour at most in any case. */
async function changed() {
  for (const wait of [0, 500]) {
    await new Promise((ok) => setTimeout(ok, wait));
    try {
      return await dangerouslyDeleteByTag(SHOWN);
    } catch (e) {
      console.error('Vercel kept its copy of the homes:', (e as Error).message);
    }
  }
}

async function begin(setupKey: string): Promise<FastifyInstance> {
  // Vercel lets resting connections close before it puts this to sleep: none is found broken on waking.
  const db = await openDb(attachDatabasePool);
  try {
    await migrate(db);
    await seed(db);
    // Vercel's proxy is the one hop in front, and writes the visitor's address itself.
    const made = await buildApp({ db, now: Date.now, secure: true, setupKey, proxy: true, site: process.env.SITE, changed, later: waitUntil });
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
  // vercel.json gives the homes an address of their own, so that Vercel's copy is never taken for another answer.
  if (/[?&]kept=project$/.test(req.url ?? '')) req.url = '/api/public/project';
  try {
    const ready = await (app ??= begin(setupKey));
    ready.server.emit('request', req, res);
  } catch (e) {
    app = null; // The next request tries again.
    console.error('The API could not start:', (e as Error).message);
    say(res, 'The server can’t be reached. Please try again in a moment', 'offline');
  }
}
