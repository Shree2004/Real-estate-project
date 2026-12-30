import { useState } from 'react';
import { can, type AdminType } from '@re/shared';
import { ApiError, patch, saveOver, wordsOf } from './api';
import { meanwhileWords, plural } from './format';
import { RoomTable } from './Home';
import { say, useDesk } from './store';
import { meanwhile, typed, without, type Typed } from './typing';
import { Card, Field, Input, Num, Page, SaveBar } from './ui';

type Changes = Partial<Omit<AdminType, 'id' | 'version'>>;

export function Types() {
  const { types, homes, me } = useDesk();
  const edit = can(me!.role, 'homes.edit');
  const [drafts, setDrafts] = useState<Record<string, Typed<AdminType>>>({});
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const keep = (id: string, next: (old?: Typed<AdminType>) => Typed<AdminType> | undefined) =>
    setDrafts(({ [id]: old, ...rest }) => {
      const now = next(old);
      return now ? { ...rest, [id]: now } : rest;
    });
  const put = (t: AdminType, c: Changes) => {
    keep(t.id, (old) => typed(t, old, c));
    setWrong('');
  };
  const store = (t: AdminType) => useDesk.setState((s) => ({ types: s.types.map((x) => (x.id === t.id ? t : x)) }));
  const save = async () => {
    setBusy(true);
    try {
      for (const t of types.filter((x) => drafts[x.id])) {
        const { changes } = drafts[t.id];
        const next = await saveOver<AdminType>(changes, {
          newest: () => useDesk.getState().types.find((x) => x.id === t.id)!,
          send: (version) => patch(`/types/${t.id}`, { version, changes }),
          theirs: (d) => d.type,
          take: store,
        });
        keep(t.id, (old) => without(next, old, changes));
      }
      say('Home types saved');
    } catch (e) {
      setWrong(e instanceof ApiError && e.overlap ? '' : wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const waiting = types.filter((t) => drafts[t.id]);
  const theirs = waiting.map((t) => meanwhile(t, drafts[t.id])).find(Boolean);
  return (
    <Page title="Home types" note="Change something here and every home of that type follows, except where a home has its own">
      <div className="grid gap-4 xl:grid-cols-2">
        {types.map((t) => {
          const now = { ...t, ...drafts[t.id]?.changes };
          const is = (k: keyof Changes) => k in (drafts[t.id]?.changes ?? {});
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
        {theirs ? <span className="text-(--s-bad)">{meanwhileWords(theirs)}</span> : `Changes to ${waiting.map((t) => t.name).join(' and ')} not saved yet`}
      </SaveBar>
    </Page>
  );
}
