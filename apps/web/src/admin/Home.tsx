import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { allIn, kingHeights, can, formatINR, roomArea, roomFeet, type AdminHome, type Change, type LayoutRoom, type RoomSizes } from '@re/shared';
import { ApiError, get, wordsOf } from './api';
import { FloorFigure } from './Floor';
import { ago, changeWords, count, feet, meanwhileWords, plural, rupees, STATUSES, mid } from './format';
import { draft, say, saveHome, useDesk, type HomeChanges } from './store';
import { meanwhile } from './typing';
import { Card, Empty, Feet, Field, H2, Icon, Input, linkButton, Money, Num, Page, Choice, SaveBar, StatusWord, Dot, TextArea } from './ui';

/** The rooms of a type as drawn, each with its size in inches. */
export function roomsOf(typeId: string): { name: string; size: [number, number]; room: LayoutRoom }[] {
  const l = kingHeights.unitTypes.find((t) => t.id === typeId)?.layout;
  return l ? [...l.rooms, ...l.outdoor].map((r) => ({ name: r.name, size: roomFeet(r).map((f) => Math.round(f * 12)) as [number, number], room: r })) : [];
}

/** Every room with its width and depth; an empty one follows what stands behind it. */
export function RoomTable({ typeId, value, base, onChange, disabled }: { typeId: string; value: RoomSizes; base?: RoomSizes; onChange: (v: RoomSizes) => void; disabled?: boolean }) {
  const put = (name: string, i: 0 | 1, inches: number | null, from: [number, number]) => {
    const { [name]: old, ...rest } = value;
    const next: [number, number] = [...(old ?? from)];
    next[i] = inches ?? from[i];
    onChange(next[0] === from[0] && next[1] === from[1] ? rest : { ...rest, [name]: next });
  };
  return (
    <table className="mt-4 w-full text-[14px] tabular-nums">
      <thead>
        <tr className="text-left text-[13px] text-(--s-ink2) [&_th]:!static [&_th]:!bg-transparent">
          <th className="h-9 font-normal">Room</th>
          <th className="w-[112px] font-normal">Width</th>
          <th className="w-[112px] pl-2 font-normal">Depth</th>
          <th className="w-[84px] text-right font-normal">Sq ft</th>
        </tr>
      </thead>
      <tbody>
        {roomsOf(typeId).map((r) => {
          const from = base?.[r.name] ?? r.size;
          const [w, d] = value[r.name] ?? from;
          const own = !!value[r.name];
          return (
            <tr key={r.name}>
              <td className="py-1.5 pr-3">
                {r.name}
                {own && <span className="block text-[12px] leading-4 text-(--s-mute)">was {feet(from[0])} × {feet(from[1])}</span>}
              </td>
              {([w, d] as const).map((v, i) => (
                <td key={i} className={`py-1.5 ${i ? 'pl-2' : ''}`}>
                  <Feet aria-label={`${r.name}, ${i ? 'depth' : 'width'}`} disabled={disabled} value={v} onChange={(x) => put(r.name, i as 0 | 1, x, from)} className={`h-9 ${own ? '' : 'text-(--s-ink2)'}`} />
                </td>
              ))}
              <td className="py-1.5 text-right text-(--s-ink2)">{count(Math.round(roomArea({ ...r.room, size: [w / 12, d / 12] })))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Home() {
  const { id } = useParams();
  const h = useDesk((s) => s.homes.find((x) => x.id === id));
  if (!h)
    return (
      <Page title="Home">
        <Card>
          <Empty title={`There is no home ${id}`} />
        </Card>
      </Page>
    );
  return <Editor key={h.id} h={h} />;
}

function Editor({ h }: { h: AdminHome }) {
  const { homes, types, towers, me, drafts } = useDesk();
  const go = useNavigate();
  const mine: HomeChanges = drafts[h.id]?.changes ?? {};
  const theirs = meanwhile(h, drafts[h.id]);
  const now: AdminHome = { ...h, ...mine };
  const type = types.find((t) => t.id === h.unitTypeId)!;
  const tower = towers.find((t) => t.id === h.towerId)!;
  const beside = homes.filter((x) => x.towerId === h.towerId && x.floorNumber === h.floorNumber);
  const edit = can(me!.role, 'homes.edit');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const [history, setHistory] = useState<Change[] | null>(null);
  useEffect(() => {
    let on = true;
    get<Change[]>(`/homes/${h.id}/history`).then((c) => on && setHistory(c), () => {});
    return () => void (on = false);
  }, [h.id, h.version]);

  const put = (c: HomeChanges) => {
    draft(h.id, c);
    setWrong('');
  };
  const is = (k: keyof HomeChanges) => k in mine;
  const changed = Object.keys(mine).length;
  const area = now.carpetArea ?? type.carpetArea;
  const total = allIn(now);

  const save = async () => {
    setBusy(true);
    try {
      await saveHome(h.id, mine);
      say(`Home ${h.id} saved`);
    } catch (e) {
      // Where someone else was first in the same place, the bar says so by itself.
      setWrong(e instanceof ApiError && e.overlap ? '' : `${wordsOf(e)}. Your changes are still here: please look them over, then save again`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      before={
        <Link to={`/admin/floors/${h.towerId}/${h.floorNumber}`} className="mb-1 inline-flex items-center gap-1 text-[14px] text-(--s-ink2) hover:text-(--s-ink)">
          <Icon name="left" className="-ml-1" /> {tower.name}, floor {h.floorNumber}
        </Link>
      }
      title={`Home ${h.id}`}
      note={`${type.name}, ${count(area)} sq ft${h.version > 1 ? `, changed ${mid(ago(h.updatedAt))}` : ''}`}
      actions={
        <>
          <Choice label="Homes on this floor" value={h.id} onPick={(x) => go(`/admin/homes/${x}`)} options={beside.map((x) => ({ value: x.id, label: <><Dot status={x.status} /> {x.id}</> }))} />
          <a href={`/unit/${h.id}?tower=${h.towerId}`} target="_blank" rel="noreferrer" className={linkButton()}>
            <Icon name="site" /> See it on the site
          </a>
        </>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <div className="grid min-w-0 content-start gap-4">
          <Card className="p-6">
            <H2>Status</H2>
            <div className="mt-4 flex flex-wrap items-end gap-4">
              <Choice label="Status" value={now.status} onPick={(status) => put({ status, ...(status === 'available' ? { statusNote: null } : {}) })} options={STATUSES.map((s) => ({ value: s, label: <StatusWord status={s} /> }))} />
              {now.status !== 'available' && (
                <Field label={now.status === 'hold' ? 'Held for' : 'Buyer'} changed={is('statusNote')} className="min-w-[220px] flex-1">
                  {(id) => <Input id={id} value={now.statusNote ?? ''} maxLength={200} placeholder="Only seen here, never on the site" onChange={(e) => put({ statusNote: e.target.value || null })} />}
                </Field>
              )}
            </div>
          </Card>

          <Card className="p-6">
            <H2 note={edit ? 'Write 1,75,00,000 or 1.75 cr' : undefined}>Price</H2>
            <fieldset disabled={!edit} className="mt-4 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
              <Field label="Price of the home" changed={is('price')} hint={`${rupees(now.price / area)} per sq ft`}>
                {(id) => <Money id={id} value={now.price} onChange={(price) => put({ price })} />}
              </Field>
              <Field label="Parking" changed={is('parkingCharge')}>
                {(id) => <Money id={id} value={now.parkingCharge} onChange={(parkingCharge) => put({ parkingCharge })} />}
              </Field>
              <Field label="Other charges" changed={is('otherCharges')} hint="Club, maintenance and the like">
                {(id) => <Money id={id} value={now.otherCharges} onChange={(otherCharges) => put({ otherCharges })} />}
              </Field>
              <Field label="GST, percent" changed={is('gstPercent')}>
                {(id) => <Num id={id} decimals empty={false} value={now.gstPercent} onChange={(v) => put({ gstPercent: v ?? 0 })} />}
              </Field>
            </fieldset>
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-(--s-line) pt-4">
              <p className="text-[14px] text-(--s-ink2)">With charges and GST, before stamp duty and registration</p>
              <p className="text-[24px] leading-8 font-semibold tracking-[-0.02em] tabular-nums">{rupees(total)}</p>
            </div>
          </Card>

          <Card className="p-6">
            <H2 note="In square feet">Areas</H2>
            <fieldset disabled={!edit} className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Carpet area" changed={is('carpetArea')} hint={now.carpetArea === null ? `As every ${type.name}` : `Its own. Clear it to follow the ${type.name}: ${count(type.carpetArea)}`}>
                {(id) => <Num id={id} value={now.carpetArea} placeholder={count(type.carpetArea)} onChange={(v) => put({ carpetArea: v === type.carpetArea ? null : v })} />}
              </Field>
              <Field label="Balcony" changed={is('balconyArea')}>
                {(id) => <Num id={id} value={now.balconyArea} onChange={(balconyArea) => put({ balconyArea })} />}
              </Field>
              <Field label="Built-up area" changed={is('builtUpArea')}>
                {(id) => <Num id={id} value={now.builtUpArea} onChange={(builtUpArea) => put({ builtUpArea })} />}
              </Field>
            </fieldset>
          </Card>

          <Card className="p-6">
            <H2 note={edit ? 'Write 13, 13 6 or 13′ 6″' : undefined}>
              Rooms
              {is('rooms') && <span className="ml-2 inline-block size-1.5 rounded-full bg-(--s-accent) align-middle" title="Not saved yet" />}
            </H2>
            <p className="mt-1 text-[14px] leading-5 text-(--s-ink2)">
              The sizes quoted for this home. A size left alone follows the <Link to="/admin/types" className="underline underline-offset-2">home type</Link>; the 3D home and the walk stay as they were made
            </p>
            <RoomTable typeId={h.unitTypeId} value={now.rooms} base={type.rooms} disabled={!edit} onChange={(rooms) => put({ rooms })} />
          </Card>

          <Card className="p-6">
            <H2 note="Only seen here">Also</H2>
            <fieldset disabled={!edit} className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Parking spaces" changed={is('parkingSpaces')}>
                {(id) => <Num id={id} value={now.parkingSpaces} onChange={(parkingSpaces) => put({ parkingSpaces })} />}
              </Field>
              <Field label="Furnishing" changed={is('furnishing')}>
                {(id) => <Input id={id} value={now.furnishing ?? ''} maxLength={60} placeholder="Bare, semi-furnished" onChange={(e) => put({ furnishing: e.target.value || null })} />}
              </Field>
              <Field label="Possession" changed={is('possession')}>
                {(id) => <Input id={id} type="date" value={now.possession ?? ''} onChange={(e) => put({ possession: e.target.value || null })} />}
              </Field>
              <Field label="Notes" changed={is('notes')} className="sm:col-span-3">
                {(id) => <TextArea id={id} value={now.notes ?? ''} maxLength={4000} onChange={(e) => put({ notes: e.target.value || null })} />}
              </Field>
            </fieldset>
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-4">
          <Card className="p-6">
            <H2>What buyers see</H2>
            <div className="mt-4">
              <FloorFigure homes={beside.map((x) => (x.id === h.id ? now : x))} active={h.slotCode} onPick={(slot) => go(`/admin/homes/${beside.find((x) => x.slotCode === slot)!.id}`)} />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-(--s-line) pt-4">
              <span className="text-[22px] leading-7 font-semibold tracking-[-0.02em] tabular-nums">{now.status === 'sold' ? 'Sold' : formatINR(now.price)}</span>
              <span className="text-[14px] text-(--s-ink2) tabular-nums">{now.status === 'sold' ? 'No price is shown' : `${count(area)} sq ft`}</span>
            </div>
            {changed > 0 && <p className="mt-2 text-[13px] text-(--s-accent)">After you save</p>}
          </Card>
          <Card className="overflow-hidden">
            <div className="px-6 pt-6">
              <H2>History</H2>
            </div>
            {history?.length ? (
              <ul className="mt-2 pb-4">
                {history.map((c) => (
                  <li key={c.id} className="px-6 py-2">
                    {changeWords(c).map((w) => (
                      <p key={w} className="text-[14px] leading-5">
                        {w}
                      </p>
                    ))}
                    <p className="text-[13px] leading-5 text-(--s-mute)">
                      {c.by}, {mid(ago(c.at))}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing changed yet" />
            )}
          </Card>
        </div>
      </div>
      <SaveBar show={changed > 0} busy={busy} wrong={wrong} onSave={() => void save()} onDrop={() => (draft(h.id, null), setWrong(''))}>
        {theirs ? <span className="text-(--s-bad)">{meanwhileWords(theirs)}</span> : `${plural(changed, 'change')} to home ${h.id} not saved yet`}
      </SaveBar>
    </Page>
  );
}
