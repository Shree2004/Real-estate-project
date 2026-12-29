import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The few things the API needs from a database, the same for both kinds below. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** All of it happens, or none. */
  tx<T>(work: (db: Db) => Promise<T>): Promise<T>;
  /** Several statements at once, without parameters. */
  run(sql: string): Promise<void>;
  close(): Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));

// Whole numbers as numbers (rupees stay far below 2^53), dates as they are written.
const INT8 = 20;
const NUMERIC = 1700;
const DATE = 1082;

/** Postgres inside this process, kept in a folder (or in memory, for the tests). */
async function local(folder: string | null): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  let release = () => {};
  if (folder) {
    mkdirSync(folder, { recursive: true });
    release = lock(`${folder}.lock`);
  }
  const pg = await PGlite.create(folder ?? 'memory://', { parsers: { [INT8]: Number, [NUMERIC]: Number, [DATE]: (v: string) => v } });
  type Runner = Pick<typeof pg, 'query' | 'exec'>;
  const wrap = (on: Runner, inside: boolean): Db => ({
    query: async <T,>(sql: string, params: unknown[] = []) => (await on.query<T>(sql, params)).rows,
    run: async (sql) => void (await on.exec(sql)),
    tx: (work) => (inside ? work(wrap(on, true)) : pg.transaction((t) => work(wrap(t as unknown as Runner, true)))),
    close: async () => {
      await pg.close();
      release();
    },
  });
  return wrap(pg, false);
}

/** Two programs on one folder would spoil it: the second is turned away. */
function lock(file: string) {
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'));
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = pid !== process.pid;
    } catch {
      /* left behind by a program that has ended */
    }
    if (alive) throw new Error(`The database is already open in another program (process ${pid}). Stop that one first.`);
  }
  writeFileSync(file, String(process.pid));
  const release = () => rmSync(file, { force: true });
  process.once('exit', release);
  return release;
}

/** A Postgres server, such as Neon. */
async function remote(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(INT8, Number);
  pg.types.setTypeParser(NUMERIC, Number);
  pg.types.setTypeParser(DATE, (v: string) => v);
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  type Runner = { query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }> };
  const wrap = (on: Runner, inside: boolean): Db => ({
    query: async <T,>(sql: string, params: unknown[] = []) => (await on.query(sql, params)).rows as T[],
    run: async (sql) => void (await on.query(sql)),
    tx: async (work) => {
      if (inside) return work(wrap(on, true));
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await work(wrap(client, true));
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback');
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  });
  return wrap(pool, false);
}

/** The database named by DATABASE_URL, or else the folder on this computer. */
export const openDb = (): Promise<Db> => (process.env.DATABASE_URL ? remote(process.env.DATABASE_URL) : local(resolve(process.env.DATA_DIR ?? join(here, '..', '.data', 'db'))));
export const memoryDb = (): Promise<Db> => local(null);

/** Brings the tables up to date: each file in migrations/ runs once, in order. */
export async function migrate(db: Db) {
  await db.run('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
  const done = new Set((await db.query<{ name: string }>('select name from migrations')).map((m) => m.name));
  const folder = join(here, '..', 'migrations');
  for (const name of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    await db.tx(async (t) => {
      await t.run(readFileSync(join(folder, name), 'utf8'));
      await t.query('insert into migrations (name) values ($1)', [name]);
    });
  }
}
