import { useState } from 'react';
import { can, type AdminType } from '@re/shared';
import { ApiError, patch, wordsOf } from './api';
import { plural } from './format';
import { RoomTable } from './Home';
import { say, useDesk } from './store';
import { Card, Field, Input, Num, Page, SaveBar } from './ui';

type Changes = Partial<Omit<AdminType, 'id' | 'version'>>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function Types() {
  const { types, homes, me } = useDesk();
  const edit = can(me!.role, 'homes.edit');
  const [drafts, setDrafts] = useState<Record<string, Changes>>({});
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const put = (t: AdminType, c: Changes) => {
    const next = Object.fromEntries(Object.entries({ ...drafts[t.id], ...c }).filter(([k, v]) => !same(v, t[k as keyof AdminType])));
    setDrafts(({ [t.id]: _old, ...rest }) => (Object.keys(next).length ? { ...rest, [t.id]: next } : rest));
    setWrong('');
  };
  const store = (t: AdminType) => useDesk.setState((s) => ({ types: s.types.map((x) => (x.id === t.id ? t : x)) }));
  const save = async () => {
    setBusy(true);
    try {
      for (const t of types.filter((x) => drafts[x.id])) {
        store(await patch<AdminType>(`/types/${t.id}`, { version: t.version, changes: drafts[t.id] }));
        setDrafts(({ [t.id]: _done, ...rest }) => rest);
      }
      say('Home types saved');
    } catch (e) {
      if (e instanceof ApiError && e.data.type) store(e.data.type as AdminType);
      setWrong(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const waiting = types.filter((t) => drafts[t.id]);
  return (
    <Page title="Home types" note="Change something here and every home of that type follows, except where a home has its own">
      <div className="grid gap-4 xl:grid-cols-2">
        {types.map((t) => {
          const now = { ...t, ...drafts[t.id] };
          const is = (k: keyof Changes) => k in (drafts[t.id] ?? {});
          const all = homes.filter((h) => h.unitTypeId === t.id);
          const own = all.filter((h) => h.carpetArea !== null).length;
          return (
            <Card key={t.id} className="p-6">
              <h2 className="text-[20px] leading-7 font-semibold">{t.name}</h2>
              <p className="mt-1 text-[14px] leading-5 text-(--s-ink2)">
                {plural(all.length, 'home')}
                {own ? `, ${own} with a carpet area of ${own === 1 ? 'its' : 'their'} own` : ''}
              </p>
              <fieldset disabled={!edit} className="mt-5">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field label="Name" changed={is('name')}>
                    {(id) => <Input id={id} value={now.name} maxLength={40} onChange={(e) => put(t, { name: e.target.value })} />}
                  </Field>
                  <Field label="Bedrooms" changed={is('beds')}>
                    {(id) => <Num id={id} empty={false} value={now.beds} onChange={(v) => put(t, { beds: v ?? 0 })} />}
                  </Field>
                  <Field label="Bathrooms" changed={is('baths')}>
                    {(id) => <Num id={id} empty={false} value={now.baths} onChange={(v) => put(t, { baths: v ?? 0 })} />}
                  </Field>
                  <Field label="Carpet area, sq ft" changed={is('carpetArea')}>
                    {(id) => <Num id={id} empty={false} value={now.carpetArea} onChange={(v) => put(t, { carpetArea: v ?? 0 })} />}
                  </Field>
                </div>
                <RoomTable typeId={t.id} value={now.rooms} onChange={(rooms) => put(t, { rooms })} />
              </fieldset>
            </Card>
          );
        })}
      </div>
      <SaveBar show={waiting.length > 0} busy={busy} wrong={wrong} onSave={() => void save()} onDrop={() => (setDrafts({}), setWrong(''))}>
        Changes to {waiting.map((t) => t.name).join(' and ')} not saved yet
      </SaveBar>
    </Page>
  );
}
