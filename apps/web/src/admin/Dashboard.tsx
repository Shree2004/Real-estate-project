import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { can, formatINR, STAGES, type Change, type Enquiry, type Stage } from '@re/shared';
import { get, wordsOf } from './api';
import { Note } from './Facade';
import { ago, changeWords, count, dayName, plural, STATUS, STATUSES, mid } from './format';
import { Nudge } from './Nudge';
import { useDesk } from './store';
import { Button, Card, Empty, Face, H2, Page, StatusWord, Wrong } from './ui';

interface Sums {
  today: string;
  weeks: { week: string; count: number }[];
  stages: { stage: Stage; count: number }[];
  due: Enquiry[];
  latest: Change[];
}
const WEEKS = 12;

/** The last twelve weeks, the empty ones too, up to the one we are in. */
function lastWeeks(s: Sums) {
  const now = new Date(`${s.today}T00:00:00Z`);
  const monday = now.getTime() - ((now.getUTCDay() + 6) % 7) * 864e5;
  const by = new Map(s.weeks.map((w) => [w.week, w.count]));
  return Array.from({ length: WEEKS }, (_, i) => {
    const day = new Date(monday - (WEEKS - 1 - i) * 7 * 864e5).toISOString().slice(0, 10);
    return { day, count: by.get(day) ?? 0 };
  });
}
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function Weeks({ weeks }: { weeks: ReturnType<typeof lastWeeks> }) {
  const [on, setOn] = useState<number | null>(null);
  const most = Math.max(4, ...weeks.map((w) => w.count));
  // Whole numbers on the lines.
  const step = Math.ceil(most / 4);
  const top = step * 4;
  return (
    <div className="relative mt-5 pl-7" onMouseLeave={() => setOn(null)}>
      <div className="relative h-[232px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="absolute inset-x-0 border-t border-[#edeff2]" style={{ bottom: `${i * 25}%` }}>
            <span className="absolute right-full mr-2 -translate-y-1/2 text-[12px] leading-4 text-(--s-mute) tabular-nums">{i * step}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {weeks.map((w, i) => (
            <div key={w.day} className="relative flex h-full flex-1 items-end justify-center" onMouseEnter={() => setOn(i)}>
              <div className={`w-[58%] max-w-7 rounded-t-[4px] transition-colors duration-150 ${i === WEEKS - 1 ? 'bg-(--s-act)' : on === i ? 'bg-[#66738a]' : 'bg-(--s-bar)'}`} style={{ height: `${(w.count / top) * 100}%` }} />
              {on === i && (
                <Note x="50%" y={232 * (1 - w.count / top)}>
                  <p className="text-[14px] leading-5 font-medium">{plural(w.count, 'enquiry', 'enquiries')}</p>
                  <p className="text-[13px] leading-5 text-(--s-ink2)">Week of {short(w.day)}</p>
                </Note>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* A date every third week, under the middle of its bar; the last one ends with the chart. */}
      <div className="relative mt-2 h-4 text-[12px] leading-4 whitespace-nowrap text-(--s-mute) tabular-nums">
        {weeks.map((w, i) =>
          i === WEEKS - 1 ? (
            <span key={w.day} className="absolute right-0">
              This week
            </span>
          ) : (
            (WEEKS - 1 - i) % 3 === 0 && (
              <span key={w.day} className="absolute -translate-x-1/2" style={{ left: `${((i + 0.5) / WEEKS) * 100}%` }}>
                {short(w.day)}
              </span>
            )
          ),
        )}
      </div>
      <table className="sr-only">
        <caption>Enquiries by week</caption>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.day}>
              <th scope="row">Week of {short(w.day)}</th>
              <td>{w.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Figure = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <Card className="px-4 py-4 sm:px-5">
    <p className="text-[14px] leading-5 text-(--s-ink2)">{label}</p>
    <p className="mt-1 text-[21px] leading-8 font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums sm:text-[26px] sm:leading-9">{value}</p>
    <p className="mt-1 text-[13px] leading-5 text-(--s-mute) tabular-nums">{note}</p>
  </Card>
);

/** Why an enquiry waits. */
const reason = (e: Enquiry, today: string) =>
  e.stage === 'visit' && e.visitDay && e.visitDay <= today
    ? e.visitDay === today
      ? `Visit today${e.visitTime ? ` at ${e.visitTime}` : ''}`
      : `Visit was ${mid(dayName(e.visitDay))}: did they come?`
    : e.followUp && e.followUp <= today
      ? e.followUp === today
        ? 'Follow up today'
        : `Follow-up was due ${mid(dayName(e.followUp))}`
      : `Not called yet, came ${mid(ago(e.createdAt))}`;

/** How the homes of each tower and type stand, as one bar each. */
function Stock() {
  const { homes, towers, types } = useDesk();
  const rows = towers.flatMap((t) => types.map((y) => ({ t, y, mine: homes.filter((h) => h.towerId === t.id && h.unitTypeId === y.id) }))).filter((r) => r.mine.length);
  return (
    <>
      <ul className="mt-4 space-y-4">
        {rows.map(({ t, y, mine }) => {
          const n = STATUSES.map((s) => ({ s, count: mine.filter((h) => h.status === s).length })).filter((x) => x.count);
          return (
            <li key={t.id + y.id}>
              <Link to={`/admin/homes?tower=${t.id}&type=${y.id}`} className="group block rounded-[6px]" title={n.map((x) => `${x.count} ${STATUS[x.s].name.toLowerCase()}`).join(', ')}>
                <span className="flex justify-between gap-3 text-[14px] leading-5">
                  <span className="group-hover:underline">
                    {t.name}, {y.name}
                  </span>
                  <span className="text-(--s-ink2) tabular-nums">
                    {count(mine.filter((h) => h.status === 'available').length)} of {count(mine.length)} open
                  </span>
                </span>
                <span className="mt-1.5 flex h-2.5 gap-0.5 overflow-hidden rounded-[4px]">
                  {n.map((x) => (
                    <span key={x.s} style={{ flexGrow: x.count, background: STATUS[x.s].dot }} />
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-[13px] leading-5">
        {STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-2">
            <StatusWord status={s} />
            <span className="text-(--s-mute) tabular-nums">{count(homes.filter((h) => h.status === s).length)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Dashboard() {
  const { homes, me, fresh } = useDesk();
  const [sums, setSums] = useState<Sums | null>(null);
  const [wrong, setWrong] = useState('');
  const [allDue, setAllDue] = useState(false);
  useEffect(() => {
    get<Sums>('/dashboard').then((s) => (setSums(s), setWrong('')), (e) => setWrong(wordsOf(e)));
  }, [homes, fresh]);

  const by = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s, homes.filter((h) => h.status === s)])), [homes]);
  const worth = (s: string) => by[s].reduce((n, h) => n + h.price, 0);
  const weeks = sums && lastWeeks(sums);
  const [now, before] = weeks ? [weeks[WEEKS - 1].count, weeks[WEEKS - 2].count] : [0, 0];
  const stages = STAGES.map((s) => ({ ...s, count: sums?.stages.find((x) => x.stage === s.id)?.count ?? 0 }));
  const all = stages.reduce((n, s) => n + s.count, 0);
  const most = Math.max(1, ...stages.map((s) => s.count));

  return (
    <Page title="Dashboard" note={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
      <Wrong>{wrong}</Wrong>
      <div className="grid grid-cols-1 gap-4">
        <Nudge />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Figure label="Still to sell" value={formatINR(worth('available'))} note={plural(by.available.length, 'open home')} />
          <Figure label="On hold" value={by.hold.length ? formatINR(worth('hold')) : '₹0'} note={plural(by.hold.length, 'home')} />
          <Figure label="Sold" value={by.sold.length ? formatINR(worth('sold')) : '₹0'} note={plural(by.sold.length, 'home')} />
          <Figure label="Enquiries this week" value={count(now)} note={now === before ? 'As many as last week' : `${count(Math.abs(now - before))} ${now > before ? 'more' : 'fewer'} than last week`} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card className="p-5 md:p-6">
            <H2 note={`${plural(all, 'enquiry', 'enquiries')} in all`}>Enquiries by week</H2>
            {weeks && <Weeks weeks={weeks} />}
          </Card>
          <Card className="p-5 md:p-6">
            <H2>Where they stand</H2>
            <ul className="mt-4 space-y-3">
              {stages.map((s) => (
                <li key={s.id}>
                  <Link to={`/admin/enquiries?stage=${s.id}`} className="group block rounded-[6px]">
                    <span className="flex justify-between text-[14px] leading-5">
                      <span className="group-hover:underline">{s.name}</span>
                      <span className="tabular-nums">{s.count}</span>
                    </span>
                    <span className="mt-1 block h-1.5 rounded-full bg-(--s-pick)">
                      <span className="block h-1.5 rounded-full bg-(--s-bar)" style={{ width: `${(s.count / most) * 100}%` }} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <Card className="p-5 md:p-6">
            <H2 note={`${by.available.length} of ${homes.length} open`}>Homes</H2>
            <Stock />
          </Card>
          <Card className="overflow-hidden">
            <div className="px-5 pt-5 md:px-6 md:pt-6">
              <H2 note={sums?.due.length || undefined}>Needs a call or a look</H2>
            </div>
            {sums?.due.length ? (
              <ul className="mt-3 pb-3">
                {sums.due.slice(0, allDue ? undefined : 5).map((e) => (
                  <li key={e.id}>
                    <Link to={`/admin/enquiries/${e.id}`} className="flex items-center gap-3 px-5 py-2.5 transition-colors duration-150 hover:bg-[#f8f9fa] md:px-6">
                      <Face name={e.name ?? '–'} />
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] leading-5 font-medium">{e.name}</span>
                        <span className="block text-[13px] leading-5 text-(--s-ink2)">{reason(e, sums.today)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
                {sums.due.length > 5 && (
                  <li className="px-5 pt-2 pb-2 md:px-6">
                    <Button className="w-full" onClick={() => setAllDue(!allDue)}>
                      {allDue ? 'Show the first 5' : `Show all ${sums.due.length}`}
                    </Button>
                  </li>
                )}
              </ul>
            ) : (
              <Empty title="Nobody is waiting">{all ? 'Every enquiry has been called, and no visit or follow-up is due' : 'When someone books a visit on the site, they appear here until you call them'}</Empty>
            )}
          </Card>
          <Card className="overflow-hidden lg:col-span-2 xl:col-span-1">
            <div className="px-5 pt-5 md:px-6 md:pt-6">
              <H2>Latest changes to homes</H2>
            </div>
            {sums?.latest.length ? (
              <ul className="mt-3 pb-3">
                {sums.latest.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <Link to={`/admin/homes/${c.subject}`} className="flex items-baseline gap-4 px-5 py-2.5 transition-colors duration-150 hover:bg-[#f8f9fa] md:px-6">
                      <span className="w-12 shrink-0 text-[14px] leading-5 font-semibold tabular-nums">{c.subject}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] leading-5">{changeWords(c).join(', ')}</span>
                        <span className="block text-[13px] leading-5 text-(--s-mute)">
                          {c.by}, {mid(ago(c.at))}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No changes yet">{can(me!.role, 'homes.edit') ? 'Prices and statuses you change show up here, with who changed them' : 'Statuses you change show up here'}</Empty>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
}
