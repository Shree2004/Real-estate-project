/**
 * For an Owner who has lost both phone and spare codes, run on the computer that holds the data:
 *   npm run reset-login -w @re/api -- someone@example.com
 * Removes their code app and prints a link to choose a new password. Stop the site first.
 */
import { log } from './core';
import { migrate, openDb } from './db';
import { passwordLink } from './routes/login';

try {
  process.loadEnvFile();
} catch {
  /* no .env */
}
const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Please give the email: npm run reset-login -w @re/api -- someone@example.com');
  process.exit(1);
}
const db = await openDb();
await migrate(db);
const [u] = await db.query<{ id: string; name: string }>(
  "update users set active = true, totp_on = false, totp_secret = null, totp_step = 0, spare_codes = '[]', failed = 0, locked_until = null where email = $1 returning id, name",
  [email],
);
if (u) {
  await db.query('delete from sessions where user_id = $1', [u.id]);
  await log(db, { id: null, name: 'The panel' }, { action: 'reset the login from the computer', kind: 'person', subject: u.name });
  const token = await passwordLink(db, u.id, Date.now());
  console.log(`Start the site again and open this link within 7 days:\n${process.env.SITE ?? 'http://localhost:5173'}/admin/join#${token}`);
} else console.error('Nobody has a login with that email');
await db.close();
