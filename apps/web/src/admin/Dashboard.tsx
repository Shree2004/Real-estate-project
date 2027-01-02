import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { can, formatINR, STAGES, type AdminHome, type Change, type Enquiry, type Stage, type UnitStatus } from '@re/shared';
import { get, wordsOf } from './api';
import { Dots, MiniDots, useWidth } from './Dots';
import { Note } from './Facade';
import { ago, changeWords, count, dayName, plural, STAGE_COLOR, STATUS, STATUSES, mid, type Tone } from './format';
import { Nudge } from './Nudge';
import { useDesk } from './store';
import { Button, Card, Empty, Face, H2, Icon, Page, StatusWord, Tag, Wrong, type IconName } from './ui';

/** The enquiries that came in a week, and how many of them are new, booked or lost by now: the others are in talks. */
type Week = { count: number } & Record<'new' | 'booked' | 'lost', number>;
interface Sums {
  today: string;
  weeks: ({ week: string } & Week)[];
  stages: { stage: Stage; count: number }[];
  due: Enquiry[];
  latest: Change[];
}
const WEEKS = 12;

/** The last twelve weeks, the empty ones too, up to the one we are in. */
function lastWeeks(s: Sums) {
  const now = new Date(`${s.today}T00:00:00Z`);
  const monday = now.getTime() - ((now.getUTCDay() + 6) % 7) * 864e5;
  const by = new Map(s.weeks.map((w) => [w.week, w]));
  return Array.from({ length: WEEKS }, (_, i) => {
    const day = new Date(monday - (WEEKS - 1 - i) * 7 * 864e5).toISOString().slice(0, 10);
    return { ...(by.get(day) ?? { count: 0, new: 0, booked: 0, lost: 0 }), day };
  });
}
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** How an enquiry went, from the ground up in the chart. */
const WENT = [
  { name: 'Booked', color: STAGE_COLOR.booked, of: (w: Week) => w.booked },
  { name: 'In talks', color: STAGE_COLOR.called, of: (w: Week) => w.count - w.new - w.booked - w.lost },
  { name: 'Not called yet', color: STAGE_COLOR.new, of: (w: Week) => w.new },
  { name: 'Not interested', color: STAGE_COLOR.lost, of: (w: Week) => w.lost },
];
const HIGH = 232;

/** A field of dots, each week filled as high as its enquiries, in the colours of how they went. */
function Weeks({ weeks }: { weeks: ReturnType<typeof lastWeeks> }) {
  const [on, setOn] = useState<number | null>(null);
  const [box, width] = useWidth<HTMLDivElement>();
  const most = Math.max(4, ...weeks.map((w) => w.count));
  // Whole numbers at the side, and as many rows of dots to an enquiry as there is room for.
  const step = Math.ceil(most / 4);
  const top = step * 4;
  const rows = top <= 24 ? top * Math.floor(24 / top) : 24;
  const [wide, tall] = [width / WEEKS, HIGH / rows];
  const cols = Math.max(1, Math.round((wide - 4) / tall));
  const apart = (wide - 4) / cols;

  const field: [number, number][] = [];
  const full = WENT.map((): [number, number][] => []);
  weeks.forEach((w, i) => {
    let [sum, from] = [0, 0];
    const ends = WENT.map((g) => {
      const n = g.of(w);
      sum += n;
      // However few, they get a row.
      from = n ? Math.max(from + 1, Math.round((sum / top) * rows)) : from;
      return from;
    });
    for (let r = 0; r < rows; r++) {
      const g = ends.findIndex((end) => r < end);
      for (let c = 0; c < cols; c++) (g < 0 ? field : full[g]).push([i * wide + 2 + (c + 0.5) * apart, HIGH - (r + 0.5) * tall]);
    }
  });
  const size = Math.min(apart, tall) * 0.62;
  const now = weeks[WEEKS - 1];

  return (
    <div className="relative mt-4 pt-9 pl-7" onMouseLeave={() => setOn(null)}>
      <div ref={box} className="relative" style={{ height: HIGH }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="absolute right-full mr-2 translate-y-1/2 text-[12px] leading-4 text-(--s-mute) tabular-nums" style={{ bottom: `${i * 25}%` }}>
            {i * step}
          </span>
        ))}
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${HIGH}`} width={width} height={HIGH} fill="none" className="absolute inset-0 overflow-visible" aria-hidden>
            {on !== null && <rect x={on * wide} y={-4} width={wide} height={HIGH + 8} rx={6} fill="#eef1f5" />}
            <Dots at={field} size={size * 0.8} color="#dde1e7" />
            {WENT.map((g, i) => (
              <Dots key={g.name} at={full[i]} size={size} color={g.color} />
            ))}
            <path d={`M${width - wide / 2} ${HIGH}V-8`} stroke="var(--s-ink)" strokeWidth={1.25} />
            <circle cx={width - wide / 2} cy={HIGH} r={3} fill="var(--s-ink)" />
          </svg>
        )}
        <span className="absolute right-0 bottom-full mb-2 rounded-[8px] border border-(--s-line) bg-white px-2.5 py-1 text-[13px] leading-5 font-medium whitespace-nowrap tabular-nums shadow-[0_2px_8px_-2px_rgb(16_24_40/0.12)]">{count(now.count)} so far this week</span>
        <div className="absolute inset-0 flex">
          {weeks.map((w, i) => (
            <div key={w.day} className="relative h-full flex-1" onMouseEnter={() => setOn(i)}>
              {on === i && (
                <Note x={i < 2 ? '110px' : i > WEEKS - 3 ? 'calc(100% - 100px)' : '50%'} y={HIGH * (1 - Math.min(1, w.count / top))}>
                  <p className="text-[14px] leading-5 font-medium">{plural(w.count, 'enquiry', 'enquiries')}</p>
                  <p className="text-[13px] leading-5 text-(--s-ink2)">Week of {short(w.day)}</p>
                  {w.count > 0 && (
                    <ul className="mt-1.5 text-[13px] leading-5">
                      {[...WENT].reverse().map(
                        (g) =>
                          g.of(w) > 0 && (
                            <li key={g.name} className="flex items-center gap-2 tabular-nums">
                              <span className="size-2 rounded-full" style={{ background: g.color }} />
                              {g.name}
                              <span className="ml-auto pl-4 font-medium">{g.of(w)}</span>
                            </li>
                          ),
                      )}
                    </ul>
                  )}
                </Note>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* A date every third week, under the middle of it; the last one ends with the chart. */}
      <div className="relative mt-3 h-4 text-[12px] leading-4 whitespace-nowrap text-(--s-mute) tabular-nums">
        {weeks.map((w, i) =>
          i === WEEKS - 1 ? (
            <span key={w.day} className="absolute right-0 font-medium text-(--s-ink)">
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
      {/* For reading aloud. (A table takes the width it needs, hidden or not: so what holds it is hidden.) */}
      <div className="sr-only">
        <table>
          <caption>Enquiries by week</caption>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">All</th>
              {WENT.map((g) => (
                <th key={g.name} scope="col">
                  {g.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.day}>
                <th scope="row">{short(w.day)}</th>
                <td>{w.count}</td>
                {WENT.map((g) => (
                  <td key={g.name}>{g.of(w)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const HUE = {
  green: { tile: 'bg-[#e3f7ee] text-[#0b7350]', dots: STATUS.available.dot },
  orange: { tile: 'bg-[#fff0dd] text-[#a8500a]', dots: STATUS.hold.dot },
  violet: { tile: 'bg-[#efeaff] text-[#5b3fc4]', dots: STATUS.sold.dot },
  blue: { tile: 'bg-[#e6eeff] text-[#1f4fd0]', dots: STAGE_COLOR.new },
};
/** One number, with its sign, its colour and a small picture of what it is made of. */
const Figure = ({ label, value, note, hue, icon, to, values, said }: { label: string; value: string; note: React.ReactNode; hue: keyof typeof HUE; icon: IconName; to: string; values: number[] | null; said: string }) => (
  <Link to={to} className="group desk-card @container flex flex-col rounded-[18px] p-3.5 transition-[border-color,box-shadow] duration-150 hover:border-[#cfd5dd] hover:shadow-[0_6px_18px_-8px_rgb(16_24_40/0.16)] sm:p-5">
    <span className="flex items-center gap-2.5 @max-[180px]:flex-col @max-[180px]:items-start">
      <span className={`grid size-8 shrink-0 place-items-center rounded-[10px] sm:size-9 ${HUE[hue].tile}`}>
        <Icon name={icon} />
      </span>
      <span className="min-w-0 text-[14px] leading-5 font-medium">{label}</span>
      <Icon name="go" className="ml-auto text-(--s-mute) transition-colors duration-150 group-hover:text-(--s-ink) @max-[211px]:hidden" />
    </span>
    <span className="mt-4 flex flex-1 flex-col justify-between gap-3 @min-[212px]:flex-row @min-[212px]:items-end">
      <span className="block">
        <span className="block text-[21px] leading-8 font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums sm:text-[24px] sm:leading-9">{value}</span>
        <span className="mt-0.5 block text-[13px] leading-5 text-(--s-ink2) tabular-nums">{note}</span>
      </span>
      {values && <MiniDots values={values} color={HUE[hue].dots} said={said} />}
    </span>
  </Link>
);

/** This week beside the last: up, down or the same. */
function Beside({ now, before }: { now: number; before: number }) {
  if (now === before) return 'As many as last week';
  const up = now > before;
  return (
    <>
      <span className={`font-medium ${up ? 'text-[#0b7350]' : 'text-(--s-bad)'}`}>
        <svg viewBox="0 0 8 8" className="mr-1 inline-block size-2 align-baseline" fill="currentColor" aria-hidden>
          <path d={up ? 'M4 .8 7.600 7H.4z' : 'M4 7.200.4 1h7.200z'} />
        </svg>
        {count(Math.abs(now - before))} <span className="sr-only">{up ? 'more' : 'fewer'}</span>
      </span>
      vs last week
    </>
  );
}

/** How many of these homes there are from the ground to the top, in twelve steps. */
function byHeight(homes: AdminHome[], all: AdminHome[]) {
  const top = Math.max(1, ...all.map((h) => h.floorNumber));
  const steps = Array<number>(12).fill(0);
  for (const h of homes) steps[Math.min(11, Math.max(0, Math.floor(((h.floorNumber - 1) / top) * 12)))]++;
  return steps;
}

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

/** What kind of change it was: a status by its own colour, anything else in blue. */
const changeTone = (c: Change): Tone => STATUS[c.after?.status as UnitStatus]?.tone ?? 'blue';

/** How the homes of each tower and type stand, a dot to a home. */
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
                <span className="mt-2 flex flex-wrap gap-1">
                  {n.flatMap((x) => Array.from({ length: x.count }, (_, i) => <span key={x.s + i} className="size-2 rounded-full" style={{ background: STATUS[x.s].dot }} />))}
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
  const recent = weeks?.reduce((n, w) => n + w.count, 0) ?? 0;
  const booked = weeks?.reduce((n, w) => n + w.booked, 0) ?? 0;
  const stages = STAGES.map((s) => ({ ...s, count: sums?.stages.find((x) => x.stage === s.id)?.count ?? 0 }));
  const all = stages.reduce((n, s) => n + s.count, 0);
  const most = Math.max(1, ...stages.map((s) => s.count));

  return (
    <Page title="Dashboard" note={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
      <Wrong>{wrong}</Wrong>
      <div className="grid grid-cols-1 gap-4">
        <Nudge />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Figure label="Still to sell" hue="green" icon="key" to="/admin/homes?status=available" value={by.available.length ? formatINR(worth('available')) : '₹0'} note={plural(by.available.length, 'open home')} values={byHeight(by.available, homes)} said="By floor" />
          <Figure label="On hold" hue="orange" icon="clock" to="/admin/homes?status=hold" value={by.hold.length ? formatINR(worth('hold')) : '₹0'} note={plural(by.hold.length, 'home')} values={byHeight(by.hold, homes)} said="By floor" />
          <Figure label="Sold" hue="violet" icon="check" to="/admin/homes?status=sold" value={by.sold.length ? formatINR(worth('sold')) : '₹0'} note={plural(by.sold.length, 'home')} values={byHeight(by.sold, homes)} said="By floor" />
          <Figure label="Enquiries this week" hue="blue" icon="enquiries" to="/admin/enquiries" value={count(now)} note={<Beside now={now} before={before} />} values={weeks && weeks.map((w) => w.count)} said="12 weeks" />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card className="p-5 md:p-6">
            <H2 note={all > recent ? `${plural(all, 'enquiry', 'enquiries')} in all` : undefined}>Enquiries by week</H2>
            {weeks && (
              <>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <p className="flex items-baseline gap-2.5 text-[13px] leading-5 text-(--s-ink2)">
                    <span className="text-[30px] leading-9 font-semibold tracking-[-0.02em] text-(--s-ink) tabular-nums">{count(recent)}</span>
                    in 12 weeks
                    {booked > 0 && (
                      <Tag tone="green" className="self-center font-medium tabular-nums">
                        {count(booked)} booked
                      </Tag>
                    )}
                  </p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-5">
                    {WENT.map((g) => (
                      <li key={g.name} className="flex items-center gap-2 whitespace-nowrap">
                        <span className="size-2 rounded-full" style={{ background: g.color }} aria-hidden />
                        {g.name}
                      </li>
                    ))}
                  </ul>
                </div>
                <Weeks weeks={weeks} />
              </>
            )}
          </Card>
          <Card className="p-5 md:p-6">
            <H2>Where they stand</H2>
            <ul className="mt-4 space-y-3">
              {stages.map((s) => (
                <li key={s.id}>
                  <Link to={`/admin/enquiries?stage=${s.id}`} className="group block rounded-[6px]">
                    <span className="flex justify-between text-[14px] leading-5">
                      <span className="group-hover:underline">{s.name}</span>
                      <span className="font-medium tabular-nums">{count(s.count)}</span>
                    </span>
                    <span className="mt-1.5 block h-2 rounded-full" style={{ background: `color-mix(in srgb, ${STAGE_COLOR[s.id]} 14%, white)` }}>
                      <span className="block h-2 rounded-full" style={{ width: `${(s.count / most) * 100}%`, background: STAGE_COLOR[s.id] }} />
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
                      <Face name={e.name ?? '–'} tone={e.stage === 'new' ? 'blue' : 'amber'} />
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
                    <Link to={`/admin/homes/${c.subject}`} className="flex items-center gap-3 px-5 py-2.5 transition-colors duration-150 hover:bg-[#f8f9fa] md:px-6">
                      <Tag tone={changeTone(c)} className="min-w-14 justify-center font-semibold tabular-nums">
                        {c.subject}
                      </Tag>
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
