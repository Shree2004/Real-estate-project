import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Change } from '@re/shared';
import { get, wordsOf } from './api';
import { changeWords, dayName, groups, time } from './format';
import { Button, Card, Empty, Page, Choice, Search, Wrong } from './ui';

const KINDS = [
  { value: '', label: 'All' },
  { value: 'home', label: 'Homes' },
  { value: 'type', label: 'Types' },
  { value: 'enquiry', label: 'Enquiries' },
  { value: 'settings', label: 'Settings' },
  { value: 'person', label: 'People' },
  { value: 'login', label: 'Logins' },
  { value: 'export', label: 'Files and copies' },
];

/** What it was done to. */
function Subject({ c }: { c: Change }) {
  if (c.kind === 'home')
    return (
      <Link to={`/admin/homes/${c.subject}`} className="underline underline-offset-2">
        home {c.subject}
      </Link>
    );
  if (c.kind === 'enquiry')
    return (
      <Link to={`/admin/enquiries/${c.subject}`} className="underline underline-offset-2">
        enquiry {c.subject}
      </Link>
    );
  if (c.kind === 'settings') return <>the settings</>;
  return c.subject && c.subject !== c.by ? <>{c.subject}</> : null;
}

export function Activity() {
  const [kind, setKind] = useState('');
  const [find, setFind] = useState('');
  const [rows, setRows] = useState<Change[] | null>(null);
  const [more, setMore] = useState(false);
  const [wrong, setWrong] = useState('');
  const ask = (before?: number) => {
    const q = new URLSearchParams({ ...(kind && { kind }), ...(find.trim() && { find: find.trim() }), ...(before && { before: String(before) }) });
    return get<Change[]>(`/activity?${q}`);
  };
  useEffect(() => {
    let on = true;
    const t = setTimeout(
      () =>
        ask().then(
          (r) => on && (setRows(r), setMore(r.length === 50), setWrong('')),
          (e) => on && setWrong(wordsOf(e)),
        ),
      find ? 250 : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [kind, find]);
  const days = rows && groups(rows, (c) => dayName(c.at));

  return (
    <Page title="Activity" note="Who changed what. Nobody can alter or delete this">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Choice label="Kind" value={kind} onPick={setKind} options={KINDS} />
        <Search aria-label="Find in the activity" placeholder="Person or home" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <Wrong>{wrong}</Wrong>
      <Card>
        {days?.length ? (
          <>
            {days.map(([day, list]) => (
              <div key={day} className="grid gap-x-6 border-b border-[#edeff2] px-6 py-5 last:border-0 md:grid-cols-[120px_1fr]">
                <h2 className="pb-2 text-[14px] leading-6 text-(--s-ink2)">{day}</h2>
                <ul className="space-y-3">
                  {list.map((c) => (
                    <li key={c.id} className="grid grid-cols-[72px_1fr] gap-x-3 text-[14px] leading-6">
                      <span className="text-(--s-mute) tabular-nums">{time(c.at)}</span>
                      <span>
                        {c.by} {c.action} <Subject c={c} />
                        {changeWords(c).length > 0 && <span className="block text-[14px] leading-5 text-(--s-ink2)">{changeWords(c).join(', ')}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {more && (
              <div className="px-6 py-4">
                <Button onClick={() => void ask(rows!.at(-1)!.id).then((r) => (setRows([...rows!, ...r]), setMore(r.length === 50)), (e) => setWrong(wordsOf(e)))}>Show earlier</Button>
              </div>
            )}
          </>
        ) : (
          rows && <Empty title={kind || find ? 'Nothing found' : 'Nothing yet'} />
        )}
      </Card>
    </Page>
  );
}
