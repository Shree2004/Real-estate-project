import { useEffect, useMemo, useRef } from 'react';
import { bounds, formatArea, formatINR, roomSize, type LayoutRoom, type Pt, type Unit, type UnitLayout, type UnitType } from '@re/shared';
import { ACT, QUIET } from '../../components/controls';
import { Sign } from '../../components/PageBar';
import { STATUS_INK, STATUS_LABEL } from '../floor/FloorPanel';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export interface HomeInfo {
  unit: Unit;
  type: UnitType;
  towerName: string;
  side: string;
  facing: string;
  /** For a sold home: the nearest floor where the same home is free. */
  freeOn: number | null;
}

/** The home's details: its type and price, then its rooms, each lit in the 3D home as you point to it. */
export function HomePanel({
  info,
  rooms,
  active,
  picked,
  onHover,
  onPick,
  onWalk,
  onFreeFloor,
  fold,
}: {
  info: HomeInfo;
  rooms: LayoutRoom[];
  active: number | null;
  picked: number | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onWalk: () => void;
  onFreeFloor: () => void;
  /** On a phone: whether the rooms are open, and the arrow that opens them. */
  fold?: { open: boolean; onFold: () => void };
}) {
  const { unit, type } = info;
  const sold = unit.status === 'sold';
  // A room picked in the 3D home is brought into view in the list.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const ul = list.current;
    const row = picked !== null ? (ul?.children[picked] as HTMLElement | undefined) : undefined;
    if (!ul || !row) return;
    const top = row.offsetTop - ul.offsetTop;
    if (top < ul.scrollTop || top + row.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTo({ top: top - ul.clientHeight / 2 + row.offsetHeight / 2, behavior: 'smooth' });
  }, [picked]);
  const listed = !fold || fold.open;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`shrink-0 px-5 ${fold ? 'pt-3 pb-3' : 'pt-4 pb-4'}`}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-display text-[26px] leading-8">{type.name}</p>
          <p className="font-display text-[26px] leading-8 tabular-nums">{sold ? STATUS_LABEL.sold : formatINR(unit.price)}</p>
        </div>
        <div className="mt-1 flex justify-between gap-3 text-[14px] leading-5 text-(--s-ink2) tabular-nums">
          <p>
            {formatArea(type.carpetArea)}
            {fold ? ', ' : <br />}
            {type.beds} beds, {type.baths} baths
          </p>
          <p className="text-right">
            {!fold && unit.price !== null && <>{rupees.format(Math.round(unit.price / type.carpetArea))} per sq ft</>}
            {!fold && !sold && <br />}
            <span className={sold ? '' : STATUS_INK[unit.status]}>{sold ? `Facing ${info.facing.toLowerCase()}` : STATUS_LABEL[unit.status]}</span>
          </p>
        </div>
      </div>

      <ul ref={list} id="home-rooms" hidden={!listed} onPointerLeave={() => onHover(null)} className="scroll-sheet min-h-0 flex-1 overflow-y-auto border-y border-(--s-line)">
        {rooms.map((r, i) => (
          <li key={i} className="border-b border-(--s-line) last:border-0">
            <button
              type="button"
              onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(i)}
              onClick={() => onPick(i)}
              className={`flex h-11 w-full items-center gap-3 px-5 text-left text-[15px] transition-colors duration-150 ${picked === i ? 'bg-(--s-pick)' : active === i ? 'bg-(--s-raise)' : ''}`}
            >
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className="text-[14px] text-(--s-ink2) tabular-nums">{roomSize(r)}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className={`shrink-0 ${fold ? `px-3 pb-3 ${listed ? 'pt-3' : ''}` : 'p-4'}`}>
        {sold && info.freeOn !== null && !fold?.open && (
          <button type="button" onClick={onFreeFloor} className={`${QUIET} mb-2 h-11 w-full bg-(--s-raise)`}>
            Same home on floor {info.freeOn}
          </button>
        )}
        <div className="flex gap-2">
          {fold && (
            <button type="button" onClick={fold.onFold} aria-expanded={listed} aria-controls="home-rooms" className={`${QUIET} h-11 gap-1.5 bg-(--s-raise) pr-3 max-[359px]:px-3`}>
              Rooms
              <span className={`transition-transform duration-300 ${listed ? '' : 'rotate-180'}`}>
                <Sign name="down" />
              </span>
            </button>
          )}
          <button type="button" onClick={onWalk} className={`${ACT} h-11 min-w-0 flex-1 px-2 max-[359px]:text-[14px]`}>
            Walk through the home
          </button>
        </div>
      </div>
    </div>
  );
}

/** A small plan of the home: where you are, and a way to pick a room. */
export function MiniPlan({ layout, active, onHover, onPick, className = '' }: { layout: UnitLayout; active: number | null; onHover: (i: number | null) => void; onPick: (i: number) => void; className?: string }) {
  const all = useMemo(() => [...layout.rooms, ...layout.outdoor], [layout]);
  const b = bounds(all.flatMap((r) => r.outline));
  const pad = 1.5;
  const path = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  return (
    <div className={`sheet sheet-still rounded-[16px] p-4 ${className}`}>
      <svg viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`} className="mx-auto block max-h-[150px] w-full" onPointerLeave={() => onHover(null)}>
        {all.map((r, i) => (
          <path
            key={i}
            d={path(r.outline)}
            fill={active === i ? 'rgb(240 207 150 / .5)' : r.kind === 'outdoor' ? 'transparent' : 'rgb(255 255 255 / .06)'}
            stroke="rgb(255 255 255 / .5)"
            strokeWidth={0.3}
            strokeDasharray={r.kind === 'outdoor' ? '0.8 0.8' : undefined}
            className="cursor-pointer transition-[fill] duration-200"
            onPointerEnter={() => onHover(i)}
            onClick={() => onPick(i)}
          >
            <title>{r.name}</title>
          </path>
        ))}
        {(layout.solids ?? []).map((s, i) => (
          <rect key={`w${i}`} x={s.x} y={s.y} width={s.w} height={s.h} fill="rgb(255 255 255 / .4)" pointerEvents="none" />
        ))}
        {/* The front door, in brass. */}
        {layout.openings
          .filter((o) => o.kind === 'entry')
          .map((o, i) => (
            <line key={`e${i}`} x1={o.a[0]} y1={o.a[1]} x2={o.b[0]} y2={o.b[1]} stroke="#e3b873" strokeWidth={1.6} strokeLinecap="round" pointerEvents="none" />
          ))}
      </svg>
      <p className="mt-3 flex items-center gap-2 text-[13px] leading-4 text-(--s-ink2)">
        <span className="h-[3px] w-4 rounded-full bg-(--s-act)" /> Front door
      </p>
    </div>
  );
}
