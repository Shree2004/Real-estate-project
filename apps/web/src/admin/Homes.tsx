import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { allIn, can, formatINR, repriced, type AdminHome, type PriceChange, type UnitStatus } from '@re/shared';
import { useMedia } from '../features/unit/hooks';
import { wordsOf } from './api';
import { Facade } from './Facade';
import { ago, count, plural, readRupees, rupees, STATUS, STATUSES } from './format';
import { say, saveHome, saveMany, useDesk, type HomeChanges } from './store';
import { Button, Card, Dialog, Empty, Field, Icon, IconAct, Input, linkButton, Money, Num, Page, Choice, rowButton, Search, Select, StatusWord, Tag, Wrong } from './ui';

/** Several homes put back as they were. */
const undoing = (old: AdminHome[], keys: (keyof HomeChanges)[]) => () =>
  void saveMany(old.map((h) => ({ id: h.id, changes: Object.fromEntries(keys.map((k) => [k, h[k as keyof AdminHome]])) as HomeChanges }))).then(
    () => say('Put back as before'),
    (e) => say(wordsOf(e), { bad: true }),
  );

/** One home's status, changed at once, with a way back. */
export async function setStatus(h: AdminHome, status: UnitStatus) {
  try {
    await saveHome(h.id, { status });
    say(`Home ${h.id} is ${STATUS[status].name.toLowerCase()}`, { undo: undoing([h], ['status', 'statusNote']) });
  } catch (e) {
    say(wordsOf(e), { bad: true });
  }
}
/** The status as a small menu, for use in a row. */
export const StatusPick = ({ h, className = '' }: { h: AdminHome; className?: string }) => (
  <Tag tone={STATUS[h.status].tone} className={`relative pr-1 transition-[filter] duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--s-ink) hover:brightness-[0.97] ${className}`}>
    {STATUS[h.status].name}
    <Icon name="down" className="size-4 opacity-70" />
    <select aria-label={`Status of home ${h.id}`} value={h.status} onChange={(e) => void setStatus(h, e.target.value as UnitStatus)} className="absolute inset-0 cursor-pointer opacity-0">
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {STATUS[s].name}
        </option>
      ))}
    </select>
  </Tag>
);

type Sort = 'id' | 'floor' | 'type' | 'area' | 'status' | 'price' | 'rate' | 'total' | 'changed';

export function Homes() {
  const { homes, types, towers, me, drafts } = useDesk();
  const go = useNavigate();
  const [q, setQ] = useSearchParams();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ by: Sort; down: boolean }>({ by: 'floor', down: true });
  const [dialog, setDialog] = useState<'status' | 'price' | 'file' | null>(null);
  const last = useRef<string | null>(null);

  const [view, tower, status, type, find] = [q.get('view') ?? 'table', q.get('tower') ?? '', q.get('status') ?? '', q.get('type') ?? '', q.get('find') ?? ''];
  const put = (k: string, v: string) =>
    setQ(
      (p) => {
        if (v) p.set(k, v);
        else p.delete(k);
        return p;
      },
      { replace: true },
    );
  const edit = can(me!.role, 'homes.edit');
  const typeOf = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const towerOf = useMemo(() => new Map(towers.map((t) => [t.id, t.name])), [towers]);
  const areaOf = (h: AdminHome) => h.carpetArea ?? typeOf.get(h.unitTypeId)!.carpetArea;

  const fits = (h: AdminHome, but = '') => {
    // "28" finds the floor and its homes, "2801" the home, "20-30" a stretch of floors.
    const span = /^(\d+)\s*[-–]\s*(\d+)$/.exec(find.trim());
    const f = find.trim().toLowerCase();
    return (
      (!tower || h.towerId === tower) &&
      (but === 'status' || !status || h.status === status) &&
      (!type || h.unitTypeId === type) &&
      (!f || (span ? h.floorNumber >= +span[1] && h.floorNumber <= +span[2] : h.id.toLowerCase().startsWith(f) || String(h.floorNumber) === f || !!h.statusNote?.toLowerCase().includes(f)))
    );
  };
  const rows = useMemo(() => {
    const value: Record<Sort, (h: AdminHome) => number | string> = {
      id: (h) => h.id.padStart(6, '0'),
      floor: (h) => h.floorNumber,
      type: (h) => typeOf.get(h.unitTypeId)!.name,
      area: areaOf,
      status: (h) => STATUSES.indexOf(h.status),
      price: (h) => h.price,
      rate: (h) => h.price / areaOf(h),
      total: allIn,
      changed: (h) => (h.version > 1 ? h.updatedAt : ''),
    };
    const of = value[sort.by];
    return homes
      .filter((h) => fits(h))
      .sort((a, b) => {
        const [x, y] = [of(a), of(b)];
        return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1) || a.towerId.localeCompare(b.towerId) || a.id.localeCompare(b.id);
      });
  }, [homes, typeOf, tower, status, type, find, sort]);
  // What is chosen but filtered out isn't changed behind your back.
  const picked = rows.filter((h) => chosen.has(h.id));

  const toggle = (h: AdminHome, shift: boolean) => {
    const next = new Set(chosen);
    const from = rows.findIndex((r) => r.id === last.current);
    const to = rows.findIndex((r) => r.id === h.id);
    const on = !chosen.has(h.id);
    for (const r of shift && from >= 0 ? rows.slice(Math.min(from, to), Math.max(from, to) + 1) : [h]) {
      if (on) next.add(r.id);
      else next.delete(r.id);
    }
    last.current = h.id;
    setChosen(next);
  };
  const phone = useMedia('(max-width: 767px)');
  const Head = ({ by, children, right, className = '' }: { by: Sort; children: string; right?: boolean; className?: string }) => (
    <th scope="col" aria-sort={sort.by === by ? (sort.down ? 'descending' : 'ascending') : undefined} className={`h-10 px-3 ${right ? 'text-right' : 'text-left'} ${className}`}>
      <button type="button" onClick={() => setSort((s) => ({ by, down: s.by === by ? !s.down : by !== 'id' && by !== 'type' && by !== 'status' }))} className={`inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold whitespace-nowrap hover:text-(--s-ink) ${sort.by === by ? 'text-(--s-ink)' : 'text-(--s-ink2)'}`}>
        {children}
        {sort.by === by && <Icon name={sort.down ? 'down' : 'up'} className="-mr-1 size-4" />}
      </button>
    </th>
  );

  return (
    <Page
      full={view !== 'towers'}
      title="Homes"
      note={rows.length === homes.length ? plural(homes.length, 'home') : `${count(rows.length)} of ${plural(homes.length, 'home')}`}
      actions={
        edit && (
          <>
            <a href="/api/admin/homes.csv" className={linkButton()}>
              <Icon name="save" /> Download for Excel
            </a>
            <Button icon="load" onClick={() => setDialog('file')}>
              Upload changes
            </Button>
          </>
        )
      }
    >
      <Card className="flex min-h-0 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 p-3 md:p-4">
          <Choice
            label="Status"
            value={status}
            onPick={(v) => put('status', v)}
            options={[{ value: '', label: 'All', count: homes.filter((h) => fits(h, 'status')).length }, ...STATUSES.map((s) => ({ value: s as string, label: STATUS[s].name, count: homes.filter((h) => h.status === s && fits(h, 'status')).length }))]}
          />
          <Search aria-label="Find a home or floors" placeholder="Home, floor or 20-30" value={find} onChange={(e) => put('find', e.target.value)} />
          <Select aria-label="Tower" value={tower} onChange={(e) => put('tower', e.target.value)} className="!w-auto">
            <option value="">Both towers</option>
            {towers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Type" value={type} onChange={(e) => put('type', e.target.value)} className="!w-auto">
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <div className="lg:ml-auto">
            <Choice label="View" value={view} onPick={(v) => put('view', v === 'table' ? '' : v)} options={[{ value: 'table', label: 'Table' }, { value: 'towers', label: 'Towers' }]} />
          </div>
        </div>
      {view === 'towers' ? (
        <div className="overflow-x-auto border-t border-(--s-line) p-4 md:p-8">
          <p className="mb-6 text-center text-[14px] text-(--s-ink2)">Click windows to choose homes, or a floor’s number to open that floor</p>
          <Facade
            homes={homes}
            storey={phone ? 22 : 17}
            bay={phone ? 34 : 64}
            dim={(h) => !fits(h)}
            chosen={chosen}
            onHome={(h, e) => fits(h) && (e.detail === 2 ? go(`/admin/homes/${h.id}`) : toggle(h, false))}
            onFloor={(t, n) => go(`/admin/floors/${t}/${n}`)}
            hint="Click to choose, double-click to open"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-col px-3 pb-2 md:px-4">
          {rows.length ? (
            // (The bar for what is chosen lies over the last rows: room to scroll them clear of it.)
            <div className={`scroll-sheet min-h-0 overflow-auto max-md:max-h-[calc(100dvh-160px)] ${picked.length ? 'pb-20' : ''}`}>
              <table className="w-full text-[14px] tabular-nums">
                <thead>
                  <tr>
                    <th scope="col" className="w-11 pl-4 text-left">
                      <input
                        type="checkbox"
                        aria-label="Choose all of these"
                        className="size-4 cursor-pointer align-middle accent-(--s-act)"
                        checked={picked.length === rows.length}
                        ref={(el) => {
                          if (el) el.indeterminate = picked.length > 0 && picked.length < rows.length;
                        }}
                        onChange={() => setChosen(picked.length === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}
                      />
                    </th>
                    <Head by="id">Home</Head>
                    {!phone && <Head by="floor">Floor</Head>}
                    {!phone && <Head by="type">Type</Head>}
                    <Head by="status">Status</Head>
                    <Head by="price" right>
                      Price
                    </Head>
                    <Head by="rate" right>
                      Per sq ft
                    </Head>
                    <Head by="total" right>
                      With charges
                    </Head>
                    <Head by="area" right>
                      Carpet area
                    </Head>
                    <Head by="changed" right>
                      Changed
                    </Head>
                    {!phone && (
                      <th scope="col">
                        <span className="sr-only">Open the home</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((h) => {
                    const on = chosen.has(h.id);
                    return (
                      <tr key={h.id} className={`cursor-pointer transition-colors duration-100 ${on ? 'bg-[#f0f4fa]' : drafts[h.id] ? 'bg-[#fff8ec] shadow-[inset_3px_0_0_#e39a35]' : 'hover:bg-[#f8f9fa]'}`} onClick={() => go(`/admin/homes/${h.id}`)}>
                        <td className="h-[52px] pl-4" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" aria-label={`Choose home ${h.id}`} checked={on} onChange={(e) => toggle(h, (e.nativeEvent as MouseEvent).shiftKey)} className="size-4 cursor-pointer align-middle accent-(--s-act)" />
                        </td>
                        <td className="px-3">
                          <Link to={`/admin/homes/${h.id}`} onClick={(e) => e.stopPropagation()} className="text-[15px] font-semibold hover:underline">
                            {h.id}
                          </Link>
                          {drafts[h.id] && <span className="ml-2 text-[12px] text-(--s-accent)">not saved</span>}
                          {phone && <span className="-mt-1 block pb-1.5 text-[12px] leading-4 whitespace-nowrap text-(--s-mute)">{typeOf.get(h.unitTypeId)!.name}</span>}
                        </td>
                        {!phone && (
                          <td className="px-3 whitespace-nowrap text-(--s-ink2)">
                            {h.floorNumber}, {towerOf.get(h.towerId)}
                          </td>
                        )}
                        {!phone && <td className="px-3 whitespace-nowrap text-(--s-ink2)">{typeOf.get(h.unitTypeId)!.name}</td>}
                        <td className="px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <StatusPick h={h} />
                          {h.statusNote && !phone && <span className="ml-2 inline-block max-w-[160px] truncate align-middle text-[13px] text-(--s-mute)">{h.statusNote}</span>}
                        </td>
                        <td className={`text-right font-semibold whitespace-nowrap ${phone ? 'pr-4' : 'px-3'}`}>{rupees(h.price)}</td>
                        <td className="px-3 text-right whitespace-nowrap text-(--s-ink2)">{rupees(h.price / areaOf(h))}</td>
                        <td className="px-3 text-right whitespace-nowrap text-(--s-ink2)">{formatINR(allIn(h))}</td>
                        <td className="px-3 text-right whitespace-nowrap text-(--s-ink2)">
                          {count(areaOf(h))}
                          {h.carpetArea !== null && <span title="This home’s own, not its type’s">*</span>}
                        </td>
                        <td className="px-3 text-right text-[13px] whitespace-nowrap text-(--s-mute)">{h.version > 1 ? ago(h.updatedAt) : '–'}</td>
                        {!phone && (
                          <td className="pr-2 pl-3 text-right">
                            <Link to={`/admin/homes/${h.id}`} onClick={(e) => e.stopPropagation()} aria-label={`${edit ? 'Edit' : 'Open'} home ${h.id}`} className={rowButton}>
                              {edit && <Icon name="edit" className="size-4" />}
                              {edit ? 'Edit' : 'Open'}
                            </Link>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No homes fit">Try another number, or take a filter away</Empty>
          )}
        </div>
      )}
      </Card>

      {picked.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 md:left-(--side)">
          <div className="desk-pop pointer-events-auto flex flex-wrap items-center gap-2 rounded-[16px] p-3 pl-5">
            <p className="mr-3 text-[14px] tabular-nums" role="status">
              {plural(picked.length, 'home')} chosen
            </p>
            <Button onClick={() => setDialog('status')}>Change status</Button>
            {edit && <Button onClick={() => setDialog('price')}>Change prices</Button>}
            <IconAct icon="close" label="Choose none" onClick={() => setChosen(new Set())} />
          </div>
        </div>
      )}
      {dialog === 'status' && <ManyStatus homes={picked} onClose={(done) => (setDialog(null), done && setChosen(new Set()))} />}
      {dialog === 'price' && <ManyPrices homes={picked} areaOf={areaOf} onClose={(done) => (setDialog(null), done && setChosen(new Set()))} />}
      {dialog === 'file' && <Upload onClose={() => setDialog(null)} />}
    </Page>
  );
}

/** Before and after, home by home: nothing is saved until this has been seen. */
function Preview({ rows, what }: { rows: { h: AdminHome; from: string; to: string }[]; what: string }) {
  return (
    <div className="scroll-sheet max-h-[300px] overflow-y-auto rounded-[12px] border border-(--s-line)">
      <table className="w-full text-[14px] tabular-nums">
        <thead>
          <tr className="text-left text-[13px] [&_th]:!rounded-none">
            <th className="h-9 px-4">Home</th>
            <th className="px-4">{what} now</th>
            <th className="px-4">Will be</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.h.id}>
              <td className="h-9 px-4 font-semibold">{r.h.id}</td>
              <td className="px-4 text-(--s-ink2)">{r.from}</td>
              <td className="px-4">{r.to}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function useMany(onClose: (done: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const save = async (items: { id: string; changes: HomeChanges }[], said: string, undo?: () => void) => {
    setBusy(true);
    setWrong('');
    try {
      await saveMany(items);
      say(said, { undo });
      onClose(true);
    } catch (e) {
      setWrong(wordsOf(e));
      setBusy(false);
    }
  };
  return { busy, wrong, save };
}

function ManyStatus({ homes, onClose }: { homes: AdminHome[]; onClose: (done: boolean) => void }) {
  const [to, setTo] = useState<UnitStatus>('hold');
  const [note, setNote] = useState('');
  const { busy, wrong, save } = useMany(onClose);
  const rows = homes.filter((h) => h.status !== to || (note && to !== 'available'));
  return (
    <Dialog title={`Status of ${plural(homes.length, 'home')}`} onClose={() => onClose(false)} wide>
      <div className="space-y-4">
        <Choice label="New status" value={to} onPick={setTo} options={STATUSES.map((s) => ({ value: s, label: <StatusWord status={s} /> }))} />
        {to !== 'available' && (
          <Field label={to === 'hold' ? 'Held for' : 'Buyer'} hint="Only seen here, never on the site. Leave it empty to keep each home’s own note">
            {(id) => <Input id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        )}
        {rows.length ? <Preview what="Status" rows={rows.map((h) => ({ h, from: STATUS[h.status].name, to: STATUS[to].name }))} /> : <p className="text-[14px] text-(--s-ink2)">They are all {STATUS[to].name.toLowerCase()} already</p>}
        <Wrong>{wrong}</Wrong>
        <div className="flex justify-end">
          <Button
            kind="act"
            busy={busy}
            disabled={!rows.length}
            onClick={() => void save(rows.map((h) => ({ id: h.id, changes: { status: to, ...(note && to !== 'available' ? { statusNote: note } : {}) } })), `${plural(rows.length, 'home')} now ${STATUS[to].name.toLowerCase()}`, undoing(rows, ['status', 'statusNote']))}
          >
            Change {plural(rows.length, 'home')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function ManyPrices({ homes, areaOf, onClose }: { homes: AdminHome[]; areaOf: (h: AdminHome) => number; onClose: (done: boolean) => void }) {
  const [by, setBy] = useState<PriceChange['by']>('percent');
  const [down, setDown] = useState(false);
  const [value, setValue] = useState<number | null>(null);
  const { busy, wrong, save } = useMany(onClose);
  // The price of a sold home is what it was sold for.
  const open = homes.filter((h) => h.status !== 'sold');
  const change: PriceChange = { by, value: (value ?? 0) * (down && by !== 'perSqft' ? -1 : 1) };
  const rows = value ? open.map((h) => ({ h, price: repriced(h.price, areaOf(h), change) })).filter((r) => r.price !== r.h.price) : [];
  const bad = rows.some((r) => r.price < 1);
  const diff = rows.reduce((n, r) => n + r.price - r.h.price, 0);
  return (
    <Dialog title={`Prices of ${plural(open.length, 'home')}`} onClose={() => onClose(false)} wide>
      <div className="space-y-4">
        {open.length < homes.length && <p className="text-[14px] leading-5 text-(--s-ink2)">{plural(homes.length - open.length, 'sold home')} left out: a sold home keeps the price it was sold for</p>}
        <Choice
          label="How"
          value={by}
          onPick={(v) => (setBy(v), setValue(null))}
          options={[
            { value: 'percent', label: 'By percent' },
            { value: 'amount', label: 'By an amount' },
            { value: 'perSqft', label: 'Per sq ft' },
          ]}
        />
        <div className="flex flex-wrap items-end gap-3">
          {by !== 'perSqft' && <Choice label="Up or down" value={down ? 'down' : 'up'} onPick={(v) => setDown(v === 'down')} options={[{ value: 'up', label: 'Raise' }, { value: 'down', label: 'Lower' }]} />}
          <div className="w-[200px]" key={by}>
            {by === 'percent' ? (
              <Num decimals aria-label="Percent" placeholder="Percent, such as 2.5" value={value} onChange={setValue} />
            ) : (
              <Money aria-label={by === 'amount' ? 'Amount' : 'Rupees per square foot'} value={value ?? 0} onChange={(v) => setValue(v || null)} />
            )}
          </div>
          <p className="pb-2.5 text-[13px] text-(--s-mute)">{by === 'perSqft' ? 'times the carpet area, ' : ''}to the nearest ₹1,000</p>
        </div>
        {rows.length > 0 && (
          <>
            <Preview what="Price" rows={rows.map((r) => ({ h: r.h, from: rupees(r.h.price), to: rupees(r.price) }))} />
            <p className="text-[14px] tabular-nums text-(--s-ink2)">
              Together {rupees(Math.abs(diff))} {diff < 0 ? 'less' : 'more'} than now
            </p>
          </>
        )}
        <Wrong>{bad ? 'That would leave a home without a price' : wrong}</Wrong>
        <div className="flex justify-end">
          <Button
            kind="act"
            busy={busy}
            disabled={!rows.length || bad}
            onClick={() =>
              void save(
                rows.map((r) => ({ id: r.h.id, changes: { price: r.price } })),
                `New prices for ${plural(rows.length, 'home')}`,
                undoing(
                  rows.map((r) => r.h),
                  ['price'],
                ),
              )
            }
          >
            Change {plural(rows.length, 'price')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- the file from Excel, read back

/** Rows of a CSV, with commas or semicolons between the cells and quotes round some of them. */
export function readCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const head = t.slice(0, t.search(/\r?\n|$/));
  const comma = head.split(';').length > head.split(',').length ? ';' : head.split('\t').length > head.split(',').length ? '\t' : ',';
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') cell += t[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === comma || c === '\n') {
      rows.at(-1)!.push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** What a file would change; the columns it may change are those of the download. */
function readChanges(text: string, homes: AdminHome[], areaOf: (h: AdminHome) => number) {
  const [head, ...body] = readCsv(text);
  const at = (name: string) => head?.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase()) ?? -1;
  if (at('Home') < 0) return { items: [], faults: ['The first row needs a column called Home. Start from the file that Download for Excel gives'] };
  const faults: string[] = [];
  const items: { h: AdminHome; changes: HomeChanges; words: string[] }[] = [];
  const num = (s: string) => readRupees(s.replace(/\.0+$/, ''));
  const seen = new Set<string>();
  for (const row of body) {
    const cell = (name: string) => (at(name) < 0 ? undefined : (row[at(name)] ?? '').trim());
    const id = cell('Home')!;
    const h = homes.find((x) => x.id.toLowerCase() === id.toLowerCase());
    if (!h || seen.has(h.id)) {
      faults.push(h ? `Home ${id} is in the file twice` : `There is no home ${id || '(empty)'}`);
      continue;
    }
    seen.add(h.id);
    const changes: Record<string, unknown> = {};
    const words: string[] = [];
    const take = (name: string, key: keyof HomeChanges, now: unknown, read: (s: string) => unknown, show: (v: never) => string, empty = false) => {
      const raw = cell(name);
      if (raw === undefined || (raw === '' && !empty)) return;
      const v = raw === '' ? null : read(raw);
      if (v === null && raw !== '') return void faults.push(`Home ${h.id}: “${raw}” can’t be read as ${name.toLowerCase()}`);
      if (v === now) return;
      changes[key] = v;
      words.push(`${name} ${now === null ? 'empty' : show(now as never)} to ${v === null ? 'empty' : show(v as never)}`);
    };
    take('Status', 'status', h.status, (s) => STATUSES.find((x) => STATUS[x].name.toLowerCase() === s.toLowerCase()) ?? null, (v: UnitStatus) => STATUS[v].name);
    take('Price', 'price', h.price, num, rupees);
    take('Parking', 'parkingCharge', h.parkingCharge, num, rupees);
    take('Other charges', 'otherCharges', h.otherCharges, num, rupees);
    take('GST %', 'gstPercent', h.gstPercent, (s) => (/^\d+(\.\d+)?%?$/.test(s) ? parseFloat(s) : null), (v: number) => `${v}%`);
    take('Carpet area', 'carpetArea', areaOf(h), num, count);
    take('Balcony', 'balconyArea', h.balconyArea, num, count, true);
    take('Built-up area', 'builtUpArea', h.builtUpArea, num, count, true);
    if (words.length) items.push({ h, changes: changes as HomeChanges, words });
  }
  return { items, faults };
}

function Upload({ onClose }: { onClose: () => void }) {
  const { homes, types } = useDesk();
  const [read, setRead] = useState<(ReturnType<typeof readChanges> & { name: string }) | null>(null);
  const { busy, wrong, save } = useMany(onClose);
  const take = async (f: File | undefined) => {
    if (!f) return;
    if (/\.xls[xmb]?$/i.test(f.name)) return setRead({ name: f.name, items: [], faults: ['This is an Excel workbook. In Excel, choose Save As and then CSV UTF-8, and upload that file'] });
    setRead({ name: f.name, ...readChanges(await f.text(), homes, (h) => h.carpetArea ?? types.find((t) => t.id === h.unitTypeId)!.carpetArea) });
  };
  const ok = read && !read.faults.length;
  return (
    <Dialog title="Upload changes" onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-[14px] leading-6 text-(--s-ink2)">
          Download the homes, change status, prices, charges or areas in Excel, and save the file as CSV. Rows you leave out stay as they are. You see every change here before anything is saved.
        </p>
        <Input type="file" accept=".csv,text/csv,.xlsx,.xls" aria-label="The CSV file" onChange={(e) => void take(e.target.files?.[0])} className="cursor-pointer pt-2 text-[14px] file:mr-3 file:cursor-pointer file:border-0 file:bg-transparent file:font-medium file:text-(--s-ink)" />
        {read && read.faults.length > 0 && (
          <div role="alert" className="text-[14px] leading-6 text-(--s-bad)">
            {read.faults.slice(0, 8).map((f, i) => (
              <p key={i}>{f}</p>
            ))}
            {read.faults.length > 8 && <p>and {read.faults.length - 8} more</p>}
            <p className="text-(--s-ink2)">Please put this right in the file and choose it again. Nothing has been saved</p>
          </div>
        )}
        {ok && !read.items.length && <p className="text-[14px]">The file is the same as what is here: there is nothing to change</p>}
        {ok && read.items.length > 0 && (
          <ul className="scroll-sheet max-h-[320px] overflow-y-auto rounded-[12px] border border-(--s-line)">
            {read.items.map((i) => (
              <li key={i.h.id} className="flex gap-4 border-b border-[#edeff2] px-4 py-2 text-[14px] leading-5 tabular-nums last:border-0">
                <span className="w-12 shrink-0 font-medium">{i.h.id}</span>
                <span className="text-(--s-ink2)">{i.words.join(', ')}</span>
              </li>
            ))}
          </ul>
        )}
        <Wrong>{wrong}</Wrong>
        {ok && read.items.length > 0 && (
          <div className="flex justify-end">
            <Button
              kind="act"
              busy={busy}
              onClick={() => void save(read.items.map(({ h, changes }) => ({ id: h.id, changes })), `${plural(read.items.length, 'home')} changed from ${read.name}`)}
            >
              Change {plural(read.items.length, 'home')}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
