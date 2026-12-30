import { useState } from 'react';
import { ApiError, patch, saveOver, wordsOf } from './api';
import { meanwhileWords, plural } from './format';
import { say, useDesk, type Details } from './store';
import { meanwhile, typed, without, type Typed } from './typing';
import { Button, Card, Check, Field, H2, IconAct, Input, Num, Page, SaveBar, TextArea } from './ui';

type Changes = Partial<Omit<Details, 'version'>>;

export function Settings() {
  const stored = useDesk((s) => s.details)!;
  const [mine, setMine] = useState<Typed<Details>>();
  const draft: Changes = mine?.changes ?? {};
  const theirs = meanwhile(stored, mine);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field?: string; text: string } | null>(null);
  const now = { ...stored, ...draft };
  const put = (c: Changes) => {
    setMine((old) => typed(stored, old, c));
    setWrong(null);
  };
  const save = async () => {
    setBusy(true);
    try {
      const details = await saveOver<Details>(draft, {
        newest: () => useDesk.getState().details!,
        send: (version) => patch('/details', { version, changes: draft }),
        theirs: (d) => d.details,
        take: (details) => useDesk.setState({ details }),
      });
      setMine((old) => without(details, old, draft));
      say('Settings saved. The site shows them now');
    } catch (e) {
      setWrong(e instanceof ApiError && e.overlap ? null : { text: wordsOf(e), field: e instanceof ApiError ? e.field?.replace(/^changes\./, '').split('.')[0] : undefined });
    } finally {
      setBusy(false);
    }
  };
  /** A plain line of text. */
  const Line = (k: 'name' | 'tagline' | 'city' | 'wordmark' | 'address' | 'phone' | 'whatsapp' | 'reraNo' | 'reraAuthority' | 'reraUrl', label: string, hint?: string, className = '') => (
    <Field key={k} label={label} hint={hint} changed={k in draft} wrong={wrong?.field === k ? wrong.text : undefined} className={className}>
      {(id) => <Input id={id} value={now[k]} maxLength={300} onChange={(e) => put({ [k]: e.target.value })} />}
    </Field>
  );
  const changed = Object.keys(draft).length;

  return (
    <Page title="Settings" note="What the site says about the project">
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-6">
          <H2>Project</H2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {Line('name', 'Name')}
            {Line('wordmark', 'Developer', 'Shown at the top of the site')}
            {Line('city', 'City')}
            {Line('tagline', 'Tagline', 'In the title of the browser tab')}
            {Line('address', 'Address', undefined, 'sm:col-span-2')}
          </div>
          <div className="mt-6 border-t border-(--s-line) pt-5">
            <Check checked={now.demo} onChange={(e) => put({ demo: e.target.checked })}>
              Say on every page that the project is imaginary and its prices made up. Turn this off only once a real, registered project is in here
            </Check>
          </div>
        </Card>
        <Card className="p-6">
          <H2>Contact</H2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {Line('phone', 'Phone', 'The Call button dials this')}
            {Line('whatsapp', 'WhatsApp', 'With the country code, such as +91')}
          </div>
          <div className="mt-8">
            <H2>RERA</H2>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {Line('reraNo', 'Registration number')}
            {Line('reraAuthority', 'Authority')}
            {Line('reraUrl', 'Its website', undefined, 'sm:col-span-2')}
          </div>
        </Card>
        <Card className="p-6">
          <H2 note={now.nearby.length}>Places nearby</H2>
          <ul className="mt-4 space-y-2">
            {now.nearby.map((n, i) => {
              const set = (c: Partial<typeof n>) => put({ nearby: now.nearby.map((x, j) => (j === i ? { ...x, ...c } : x)) });
              return (
                <li key={i} className="grid grid-cols-[1fr_110px_84px_40px] items-center gap-2">
                  <Input aria-label="Place" placeholder="Place" value={n.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
                  <Input aria-label="Kind" placeholder="Kind" value={n.kind} maxLength={40} onChange={(e) => set({ kind: e.target.value })} />
                  <Num aria-label="Minutes by car" title="Minutes by car" empty={false} value={n.minutes} onChange={(v) => set({ minutes: v ?? 0 })} />
                  <IconAct icon="close" label={`Remove ${n.name || 'this place'}`} onClick={() => put({ nearby: now.nearby.filter((_, j) => j !== i) })} />
                </li>
              );
            })}
          </ul>
          <Button icon="plus" className="mt-3" disabled={now.nearby.length >= 30} onClick={() => put({ nearby: [...now.nearby, { name: '', kind: '', minutes: 10 }] })}>
            Add a place
          </Button>
          <p className="mt-3 text-[13px] leading-5 text-(--s-mute)">Name, kind and minutes by car. The map on the site is drawn for today’s places: a new one is listed, but gets no pin until the map is made again</p>
        </Card>
        <Card className="p-6">
          <H2 note={plural(now.amenities.length, 'group')}>Amenities</H2>
          <div className="mt-4 space-y-5">
            {now.amenities.map((a, i) => {
              const set = (c: Partial<typeof a>) => put({ amenities: now.amenities.map((x, j) => (j === i ? { ...x, ...c } : x)) });
              return (
                <div key={i} className="grid grid-cols-[1fr_40px] gap-2">
                  <Input aria-label="Heading" placeholder="Heading" value={a.group} maxLength={60} onChange={(e) => set({ group: e.target.value })} />
                  <IconAct icon="close" label={`Remove ${a.group || 'this group'}`} onClick={() => put({ amenities: now.amenities.filter((_, j) => j !== i) })} />
                  <Lines label={`What ${a.group || 'this group'} has, a line each`} value={a.items} onChange={(items) => set({ items })} />
                </div>
              );
            })}
          </div>
          <Button icon="plus" className="mt-3" disabled={now.amenities.length >= 12} onClick={() => put({ amenities: [...now.amenities, { group: '', items: [] }] })}>
            Add a group
          </Button>
        </Card>
      </div>
      <SaveBar show={changed > 0} busy={busy} wrong={wrong?.text} onSave={() => void save()} onDrop={() => (setMine(undefined), setWrong(null))}>
        {theirs ? <span className="text-(--s-bad)">{meanwhileWords(theirs)}</span> : `${plural(changed, 'change')} not saved yet`}
      </SaveBar>
    </Page>
  );
}

/** A list as lines of text; empty lines are left out once you leave it. */
function Lines({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <TextArea
      aria-label={label}
      placeholder="One to a line"
      rows={Math.max(2, value.length)}
      value={typed ?? value.join('\n')}
      onChange={(e) => {
        setTyped(e.target.value);
        onChange(
          e.target.value
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        );
      }}
      onBlur={() => setTyped(null)}
    />
  );
}
