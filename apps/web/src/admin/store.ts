import { create } from 'zustand';
import type { AdminHome, AdminType, Role, SiteDetails } from '@re/shared';
import { alertsOff } from './alerts';
import { ApiError, get, inTurn, patch, post, saveOver, whenLoggedOut } from './api';
import { typed, without, type Typed } from './typing';

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Has the code app. */
  code: boolean;
  /** Must set it up before anything else. */
  needsCode: boolean;
}
export type Details = SiteDetails & { version: number };
export type HomeChanges = Partial<Omit<AdminHome, 'id' | 'version' | 'updatedAt'>>;

interface Toast {
  id: number;
  text: string;
  bad?: boolean;
  undo?: () => void;
}

interface Desk {
  /** Undefined until the server has said. */
  me: Me | null | undefined;
  setup: boolean;
  key: boolean;
  /** Passwords must be hard to guess: always online. */
  strict: boolean;
  /** Said on the login page. */
  notice: string;
  loaded: boolean;
  homes: AdminHome[];
  types: AdminType[];
  towers: { id: string; name: string }[];
  team: { id: string; name: string; active: boolean }[];
  details: Details | null;
  /** Enquiries nobody has called yet. */
  fresh: number;
  /** Goes up each time everything was asked for again. */
  looked: number;
  /** Changes to a home not saved yet: kept while you look at others. */
  drafts: Record<string, Typed<AdminHome>>;
  toast: Toast | null;
}

export const useDesk = create<Desk>(() => ({
  me: undefined,
  setup: false,
  key: false,
  strict: false,
  notice: '',
  loaded: false,
  homes: [],
  types: [],
  towers: [],
  team: [],
  details: null,
  fresh: 0,
  looked: 0,
  drafts: {},
  toast: null,
}));
const set = useDesk.setState;

whenLoggedOut(() => {
  if (useDesk.getState().me) set({ me: null, loaded: false, notice: 'You have been logged out. Please log in again' });
});

// What one person typed is not the next one's to save.
let typist: string | undefined;
useDesk.subscribe(({ me, drafts }) => {
  if (!me || me.id === typist) return;
  typist = me.id;
  if (Object.keys(drafts).length) set({ drafts: {} });
});

export async function start() {
  set(await get<Pick<Desk, 'me' | 'setup' | 'key' | 'strict'>>('/start'));
}

export async function load() {
  const [homes, types, base, fresh] = await Promise.all([get<AdminHome[]>('/homes'), get<AdminType[]>('/types'), get<Pick<Desk, 'towers' | 'team' | 'details'>>('/base'), get<{ count: number }>('/enquiries/new')]);
  set((s) => ({ homes, drafts: still(s.drafts, homes), types, ...base, fresh: fresh.count, looked: s.looked + 1, loaded: true }));
}

const REST = 10 * 60_000;
const SIGNS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
/**
 * Looks again now and then, and on coming back to the tab. With nobody at the desk for ten minutes it
 * rests until someone is: a page left open would keep the database awake all day.
 */
export function watch() {
  let asked = Date.now();
  let used = Date.now();
  const look = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - asked < 15_000 || Date.now() - used > REST) return;
    asked = Date.now();
    await load().catch(() => {});
  };
  const sign = () => {
    const back = Date.now() - used > REST;
    used = Date.now();
    if (back) void look();
  };
  const every = setInterval(look, 30_000);
  window.addEventListener('focus', sign);
  window.addEventListener('focus', look);
  for (const s of SIGNS) window.addEventListener(s, sign, { passive: true });
  return () => {
    clearInterval(every);
    window.removeEventListener('focus', sign);
    window.removeEventListener('focus', look);
    for (const s of SIGNS) window.removeEventListener(s, sign);
  };
}

export async function logout() {
  // The next one at this device has nothing to do with this person's alerts.
  await alertsOff().catch(() => {});
  await post('/logout').catch(() => {});
  set({ me: null, loaded: false, drafts: {}, homes: [], notice: '' });
}

// ---------------------------------------------------------------- saying what happened

let toasts = 0;
let timer: ReturnType<typeof setTimeout>;
export function say(text: string, more: { bad?: boolean; undo?: () => void } = {}) {
  clearTimeout(timer);
  const id = ++toasts;
  set({ toast: { id, text, ...more } });
  timer = setTimeout(() => useDesk.getState().toast?.id === id && set({ toast: null }), more.undo || more.bad ? 9000 : 4000);
}
export const hush = () => set({ toast: null });

// ---------------------------------------------------------------- homes

/** What is typed and not yet saved, once the homes are these. */
const still = (drafts: Desk['drafts'], homes: AdminHome[]): Desk['drafts'] =>
  Object.fromEntries(homes.flatMap((h) => (drafts[h.id] ? [[h.id, typed(h, drafts[h.id])] as const] : [])).flatMap(([id, t]) => (t ? [[id, t]] : [])));
const put = (changed: AdminHome[]) => {
  const by = new Map(changed.map((h) => [h.id, h]));
  set((s) => {
    const homes = s.homes.map((h) => by.get(h.id) ?? h);
    return { homes, drafts: still(s.drafts, homes) };
  });
};
const known = (id: string) => useDesk.getState().homes.find((h) => h.id === id)!;
/** Someone else was first: show theirs, so that the next save starts from it. */
const takeTheirs = (e: unknown) => {
  if (e instanceof ApiError && e.code === 'changed' && Array.isArray(e.data.homes)) put(e.data.homes as AdminHome[]);
};

export async function saveHome(id: string, changes: HomeChanges): Promise<AdminHome> {
  const h = await saveOver<AdminHome>(changes, {
    newest: () => known(id),
    send: (version) => patch(`/homes/${id}`, { version, changes }),
    theirs: (d) => (d.homes as AdminHome[])[0],
    take: (x) => put([x]),
  });
  set((s) => {
    const { [id]: old, ...rest } = s.drafts;
    const left = without(h, old, changes);
    return { drafts: left ? { ...rest, [id]: left } : rest };
  });
  return h;
}

export const saveMany = (items: { id: string; changes: HomeChanges }[]): Promise<AdminHome[]> =>
  inTurn(async () => {
    const by = new Map(useDesk.getState().homes.map((h) => [h.id, h]));
    try {
      const done = await post<AdminHome[]>('/homes/many', { items: items.map((i) => ({ ...i, version: by.get(i.id)!.version })) });
      put(done);
      return done;
    } catch (e) {
      takeTheirs(e);
      throw e;
    }
  });

/** Types something over a home, not saved yet; null takes it all back. */
export const draft = (id: string, more: HomeChanges | null) =>
  set((s) => {
    const { [id]: old, ...rest } = s.drafts;
    const next = more && typed(known(id), old, more);
    return { drafts: next ? { ...rest, [id]: next } : rest };
  });
