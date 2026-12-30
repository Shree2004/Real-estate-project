import { create } from 'zustand';
import type { AdminHome, AdminType, Role, SiteDetails } from '@re/shared';
import { ApiError, get, patch, post, whenLoggedOut } from './api';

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
  /** Changes to a home not saved yet: kept while you look at others. */
  drafts: Record<string, HomeChanges>;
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
  drafts: {},
  toast: null,
}));
const set = useDesk.setState;

whenLoggedOut(() => {
  if (useDesk.getState().me) set({ me: null, loaded: false, notice: 'You have been logged out. Please log in again' });
});

export async function start() {
  set(await get<Pick<Desk, 'me' | 'setup' | 'key' | 'strict'>>('/start'));
}

export async function load() {
  const [homes, types, base, fresh] = await Promise.all([get<AdminHome[]>('/homes'), get<AdminType[]>('/types'), get<Pick<Desk, 'towers' | 'team' | 'details'>>('/base'), get<{ count: number }>('/enquiries/new')]);
  set({ homes, types, ...base, fresh: fresh.count, loaded: true });
}

/** Looks again now and then, and on coming back to the tab. */
export function watch() {
  let asked = Date.now();
  const look = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - asked < 15_000) return;
    asked = Date.now();
    await load().catch(() => {});
  };
  const every = setInterval(look, 30_000);
  window.addEventListener('focus', look);
  return () => {
    clearInterval(every);
    window.removeEventListener('focus', look);
  };
}

export async function logout() {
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

const put = (changed: AdminHome[]) => {
  const by = new Map(changed.map((h) => [h.id, h]));
  set((s) => ({ homes: s.homes.map((h) => by.get(h.id) ?? h) }));
};
/** Someone else was first: show theirs, so that the next save starts from it. */
const takeTheirs = (e: unknown) => {
  if (e instanceof ApiError && e.code === 'changed' && Array.isArray(e.data.homes)) put(e.data.homes as AdminHome[]);
};

export async function saveHome(id: string, changes: HomeChanges): Promise<AdminHome> {
  const { version } = useDesk.getState().homes.find((h) => h.id === id)!;
  try {
    const h = await patch<AdminHome>(`/homes/${id}`, { version, changes });
    put([h]);
    return h;
  } catch (e) {
    takeTheirs(e);
    throw e;
  }
}

export async function saveMany(items: { id: string; changes: HomeChanges }[]): Promise<AdminHome[]> {
  const by = new Map(useDesk.getState().homes.map((h) => [h.id, h]));
  try {
    const done = await post<AdminHome[]>('/homes/many', { items: items.map((i) => ({ ...i, version: by.get(i.id)!.version })) });
    put(done);
    return done;
  } catch (e) {
    takeTheirs(e);
    throw e;
  }
}

export const draft = (id: string, changes: HomeChanges | null) =>
  set((s) => {
    const { [id]: _old, ...rest } = s.drafts;
    return { drafts: changes && Object.keys(changes).length ? { ...rest, [id]: changes } : rest };
  });
