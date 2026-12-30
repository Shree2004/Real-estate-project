import { same } from './typing';

/** Something the API said no to, in words that can be shown. */
export class ApiError extends Error {
  /** Someone else was first, in the very place this was about. */
  overlap = false;
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** The field of the form it is about, if one. */
    readonly field?: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let onLoggedOut = () => {};
/** What to do when the login has ended. */
export const whenLoggedOut = (f: () => void) => void (onLoggedOut = f);

export async function call<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/admin${path}`, {
      method,
      ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(0, 'The server can’t be reached. Please check the connection and try again', 'offline');
  }
  const json = r.headers.get('content-type')?.includes('json');
  if (!json) throw new ApiError(r.status || 502, 'The server can’t be reached. Please try again in a moment', 'offline');
  const data = await r.json();
  if (r.ok) return data as T;
  if (r.status === 401 && data.code === 'login') onLoggedOut();
  throw new ApiError(r.status, data.error ?? 'Something went wrong. Please try again', data.code, data.field, data);
}

export const get = <T>(path: string) => call<T>('GET', path);
export const post = <T>(path: string, body?: unknown) => call<T>('POST', path, body);
export const patch = <T>(path: string, body: unknown) => call<T>('PATCH', path, body);

let line: Promise<unknown> = Promise.resolve();
/** One after the other: a change waits for the answer to the one before it, and so starts from what that one left. */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = line.then(work);
  line = mine.catch(() => {});
  return mine;
}

/**
 * Saves changes to one thing, from the newest copy known here. Should someone else have been first, but
 * with other things than these, there is no quarrel: once more, on top of theirs.
 */
export const saveOver = <T extends { version: number }>(changes: Partial<T>, how: { newest: () => T; send: (version: number) => Promise<T>; theirs: (data: Record<string, unknown>) => unknown; take: (t: T) => void }): Promise<T> =>
  inTurn(async () => {
    for (let again = false; ; again = true) {
      const mine = how.newest();
      try {
        const done = await how.send(mine.version);
        how.take(done);
        return done;
      } catch (e) {
        const theirs = e instanceof ApiError && e.code === 'changed' ? (how.theirs(e.data) as T | undefined) : undefined;
        if (!theirs) throw e;
        how.take(theirs);
        (e as ApiError).overlap = (Object.keys(changes) as (keyof T)[]).some((k) => !same(mine[k], theirs[k]));
        if (again || (e as ApiError).overlap) throw e;
      }
    }
  });

/** The words for the person, whatever went wrong. */
export const wordsOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again');
