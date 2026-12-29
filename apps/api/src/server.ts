import { buildApp } from './app';
import { migrate, openDb } from './db';
import { seed } from './seed';

try {
  process.loadEnvFile();
} catch {
  /* no .env: everything as it is on this computer */
}

const online = process.env.NODE_ENV === 'production';
const setupKey = process.env.SETUP_KEY || null;
if (online && !setupKey) throw new Error('Online the API needs a SETUP_KEY, or whoever comes first could make themselves the Owner');

const db = await openDb();
await migrate(db);
await seed(db);

const app = await buildApp({ db, now: Date.now, secure: online, setupKey, proxy: process.env.TRUST_PROXY === '1', site: process.env.SITE });
// (PORT is the host's to give, online. Here it may be meant for the website, which starts beside this.)
const port = Number(process.env.API_PORT ?? (online ? process.env.PORT : undefined) ?? 4100);
// On a laptop, only for the laptop itself.
await app.listen({ port, host: online ? '0.0.0.0' : '127.0.0.1' });
console.log(`API ready on http://127.0.0.1:${port}, data ${process.env.DATABASE_URL ? 'on the server named in DATABASE_URL' : 'on this computer'}`);

let ending = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, async () => {
    if (ending) return;
    ending = true;
    await app.close();
    await db.close();
    process.exit(0);
  });
