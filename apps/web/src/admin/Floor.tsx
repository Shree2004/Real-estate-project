import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { kingHeights, can, formatINR, type AdminHome } from '@re/shared';
import { PlanArt, PlanOverlay } from '../features/floor/FloorPlan';
import { drawingFor } from '../features/floor/plans';
import { wordsOf } from './api';
import { count, meanwhileWords, plural, rupees } from './format';
import { StatusPick } from './Homes';
import { draft, say, saveHome, useDesk } from './store';
import { meanwhile } from './typing';
import { Button, Card, Empty, Field, Icon, IconAct, linkButton, Money, Page, Wrong } from './ui';

const NOBODY = new Set<string>();

/** The floor as it is drawn on the site, coloured by today's status. */
export function FloorFigure({ homes, active, onHover, onPick, dimmed = NOBODY }: { homes: AdminHome[]; active: string | null; onHover?: (slot: string | null) => void; onPick: (slot: string) => void; dimmed?: Set<string> }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  const { towerId, floorNumber } = homes[0];
  const drawing = useMemo(() => {
    const tower = kingHeights.towers.find((t) => t.id === towerId)!;
    return drawingFor(kingHeights, tower.floors[floorNumber - 1].floorPlateId);
  }, [towerId, floorNumber]);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setK(e.contentRect.width / drawing.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [drawing]);
  const status = useMemo(() => Object.fromEntries(homes.map((h) => [h.slotCode, h.status])), [homes]);
  return (
    <div ref={box} className="relative w-full" style={{ aspectRatio: `${drawing.width} / ${drawing.height}` }}>
      <PlanArt drawing={drawing} k={k} status={status} />
      <PlanOverlay drawing={drawing} dimmed={dimmed} active={active} onHover={onHover ?? (() => {})} onPick={onPick} />
      {drawing.units.map((u) => {
        const h = homes.find((x) => x.slotCode === u.code);
        return (
          h && (
            <span
              key={u.code}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 leading-none font-semibold text-(--s-ink) tabular-nums"
              style={{ left: `${(u.badge.x / drawing.width) * 100}%`, top: `${(u.badge.y / drawing.height) * 100}%`, fontSize: Math.max(11, 22 * k) }}
            >
              {h.id}
            </span>
          )
        );
      })}
    </div>
  );
}

/** One home of the floor, with its price to change in place. */
function Row({ h, on, onHover }: { h: AdminHome; on: boolean; onHover: (slot: string | null) => void }) {
  const { types, me, drafts } = useDesk();
  const type = types.find((t) => t.id === h.unitTypeId)!;
  const area = h.carpetArea ?? type.carpetArea;
  const price = drafts[h.id]?.changes.price ?? h.price;
  const theirs = 'price' in (meanwhile(h, drafts[h.id]) ?? {});
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const edit = can(me!.role, 'homes.edit');
  const save = async () => {
    setBusy(true);
    setWrong('');
    try {
      await saveHome(h.id, { price });
      say(`Home ${h.id} is now ${rupees(price)}`);
    } catch (e) {
      setWrong(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const drop = () => {
    draft(h.id, { price: h.price });
    setWrong('');
  };
  return (
    <Card className={`p-5 transition-[border-color] duration-150 ${on ? '!border-(--s-ink)' : ''}`} onMouseEnter={() => onHover(h.slotCode)} onMouseLeave={() => onHover(null)}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link to={`/admin/homes/${h.id}`} className="text-[20px] leading-7 font-semibold tabular-nums hover:underline">
            {h.id}
          </Link>
          <p className="mt-1 text-[14px] leading-5 text-(--s-ink2) tabular-nums">
            {type.name}, {count(area)} sq ft
          </p>
        </div>
        <StatusPick h={h} />
      </div>
      {h.statusNote && <p className="mt-2 text-[14px] leading-5 text-(--s-ink2)">{h.statusNote}</p>}
      {edit ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (price !== h.price) void save();
          }}
        >
          <Field label="Price" hint={`${formatINR(price)}, ${rupees(price / area)} per sq ft`} changed={price !== h.price}>
            {(id) => <Money id={id} value={price} onChange={(v) => draft(h.id, { price: v })} />}
          </Field>
          <Wrong>{theirs ? meanwhileWords({ price: h.price }) : wrong}</Wrong>
          {price !== h.price && (
            <div className="mt-3 flex gap-2">
              <Button type="submit" kind="act" busy={busy} disabled={price < 1}>
                Save price
              </Button>
              <Button kind="bare" onClick={drop}>
                Discard
              </Button>
            </div>
          )}
        </form>
      ) : (
        <p className="mt-4 text-[18px] leading-6 tabular-nums">{rupees(h.price)}</p>
      )}
    </Card>
  );
}

export function Floor() {
  const { tower, floor } = useParams();
  const { homes, towers } = useDesk();
  const go = useNavigate();
  const [over, setOver] = useState<string | null>(null);
  const n = Number(floor);
  const mine = homes.filter((h) => h.towerId === tower && h.floorNumber === n);
  const name = towers.find((t) => t.id === tower)?.name;
  if (!mine.length || !name)
    return (
      <Page title="Floor">
        <Card>
          <Empty title="There is no such floor" />
        </Card>
      </Page>
    );
  const top = Math.max(...homes.filter((h) => h.towerId === tower).map((h) => h.floorNumber));
  const open = mine.filter((h) => h.status === 'available').length;
  return (
    <Page
      before={
        <Link to={`/admin/homes?tower=${tower}`} className="mb-1 inline-flex items-center gap-1 text-[14px] text-(--s-ink2) hover:text-(--s-ink)">
          <Icon name="left" className="-ml-1" /> Homes in {name}
        </Link>
      }
      title={`Floor ${n}`}
      note={`${name}, ${open} of ${plural(mine.length, 'home')} open`}
      actions={
        <>
          <IconAct icon="down" label="Floor below" disabled={n <= 1} onClick={() => go(`/admin/floors/${tower}/${n - 1}`)} />
          <IconAct icon="up" label="Floor above" disabled={n >= top} onClick={() => go(`/admin/floors/${tower}/${n + 1}`)} />
          <a href={`/floor/${n}?tower=${tower}`} target="_blank" rel="noreferrer" className={linkButton()}>
            <Icon name="site" /> See it on the site
          </a>
        </>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card className="grid place-items-center p-4 md:p-8">
          <div className="w-full max-w-[820px]">
            <FloorFigure homes={mine} active={over} onHover={setOver} onPick={(slot) => go(`/admin/homes/${mine.find((h) => h.slotCode === slot)!.id}`)} />
          </div>
        </Card>
        <div className="grid content-start gap-4 md:grid-cols-3 xl:grid-cols-1">
          {mine.map((h) => (
            <Row key={h.id} h={h} on={over === h.slotCode} onHover={setOver} />
          ))}
        </div>
      </div>
    </Page>
  );
}
