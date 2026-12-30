/** What has been typed over something stored, and what stood there when it was typed. */
export interface Typed<T> {
  changes: Partial<T>;
  was: Partial<T>;
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const keys = <T extends object>(o: Partial<T> | undefined) => Object.keys(o ?? {}) as (keyof T)[];

/** Types a bit more. What is the same as what is stored is no change; with nothing left, nothing. */
export function typed<T extends object>(stored: T, old: Typed<T> | undefined, more: Partial<T> = {}): Typed<T> | undefined {
  const all = { ...old?.changes, ...more } as Partial<T>;
  const left = keys<T>(all).filter((k) => !same(all[k], stored[k]));
  if (!left.length) return undefined;
  const from = (o: Partial<T>, k: keyof T) => [k, o[k]] as const;
  return {
    changes: Object.fromEntries(left.map((k) => from(all, k))) as Partial<T>,
    was: Object.fromEntries(left.map((k) => (old && k in old.was ? from(old.was, k) : from(stored, k)))) as Partial<T>,
  };
}

/** Once these are saved: what is left of the typing, such as what was typed since. */
export function without<T extends object>(stored: T, mine: Typed<T> | undefined, saved: Partial<T>): Typed<T> | undefined {
  const left = (o: Partial<T> = {}) => Object.fromEntries(keys<T>(o).filter((k) => !(k in saved && same(mine!.changes[k], saved[k]))).map((k) => [k, o[k]])) as Partial<T>;
  return mine && typed(stored, { changes: left(mine.changes), was: left(mine.was) });
}

/** What someone else has saved meanwhile in the very places typed in: saving would go over it. Null if nothing. */
export function meanwhile<T extends object>(stored: T, mine: Typed<T> | undefined): Partial<T> | null {
  const under = keys<T>(mine?.was).filter((k) => !same(mine!.was[k], stored[k]));
  return under.length ? (Object.fromEntries(under.map((k) => [k, stored[k]])) as Partial<T>) : null;
}
