import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { bounds, formatArea, formatINR, roomSize, type LayoutRoom, type Project, type Pt, type Unit, type UnitLayout, type UnitType } from '@re/shared';
import { Chip } from '../floor/FloorPanel';
import { Section } from '../../components/Section';
import { useVisit } from '../../store/visit';
import { IllustrationNote, LegalLine } from '../../components/Legal';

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

export function Brand({ project }: { project: Project }) {
  return (
    <a href="/" className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05]">
        <span className="pl-[0.08em] font-display text-[14px] tracking-[0.08em] text-brass-300">{project.branding.monogram}</span>
      </span>
      <span className="leading-none">
        <span className="block font-display text-[15px] tracking-[0.2em] text-white uppercase">{project.branding.wordmark}</span>
        <span className="mt-1.5 block text-[9.5px] tracking-[0.26em] text-white/55 uppercase">
          {project.name} · {project.city}
        </span>
      </span>
    </a>
  );
}

/** Name, status and the numbers a buyer asks first. */
export function HomeHeader({ info, compact }: { info: HomeInfo; compact?: boolean }) {
  const { unit, type } = info;
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold tracking-[0.22em] text-white/50 uppercase">
          {info.towerName} · Floor {unit.floorNumber}
        </p>
        <Chip status={unit.status} />
      </div>
      <h1 className={`mt-1.5 font-display leading-tight text-white ${compact ? 'text-[24px]' : 'text-[30px]'}`}>Home {unit.id}</h1>
      <p className="mt-0.5 text-[12.5px] text-white/60">
        {type.name} · {info.side} · faces {info.facing}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/10 bg-white/10">
        {[
          ['Carpet', formatArea(type.carpetArea)],
          ['Beds', String(type.beds)],
          ['Baths', String(type.baths)],
        ].map(([k, v]) => (
          <div key={k} className="bg-[#0f182b] px-3 py-2.5">
            <dt className="text-[9.5px] tracking-[0.14em] text-white/50 uppercase">{k}</dt>
            <dd className="mt-0.5 text-[13px] font-medium text-white tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function RoomsList({ rooms, active, onHover, onPick }: { rooms: LayoutRoom[]; active: number | null; onHover: (i: number | null) => void; onPick: (i: number) => void }) {
  return (
    <ul onPointerLeave={() => onHover(null)} className="space-y-1">
      {rooms.map((r, i) => (
        <li key={i}>
          <button
            onPointerEnter={() => onHover(i)}
            onClick={() => onPick(i)}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
              active === i ? 'bg-white/[0.08] ring-1 ring-brass-300/40' : 'hover:bg-white/[0.04]'
            }`}
          >
            <span className={`size-1.5 shrink-0 rounded-full ${KIND_DOT[r.kind]}`} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-white">{r.name}</span>
            <span className="text-[11.5px] text-white/55 tabular-nums">{roomSize(r)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const KIND_DOT: Record<LayoutRoom['kind'], string> = {
  bedroom: 'bg-[#c9a47c]',
  living: 'bg-[#d9b98d]',
  kitchen: 'bg-[#a9b6b9]',
  bath: 'bg-[#9fbccb]',
  foyer: 'bg-[#cfc5b6]',
  study: 'bg-[#b59c80]',
  outdoor: 'bg-[#7ea563]',
};

/** Rooms and price, under two tabs. */
export function HomeTabs({
  info,
  rooms,
  active,
  onHover,
  onPick,
  onFreeFloor,
}: {
  info: HomeInfo;
  rooms: LayoutRoom[];
  active: number | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onFreeFloor: () => void;
}) {
  const [tab, setTab] = useState<'rooms' | 'price'>('rooms');
  const sold = info.unit.status === 'sold';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex border-b border-white/10">
        {(
          [
            ['rooms', 'Rooms', rooms.length],
            ['price', 'Price', null],
          ] as const
        ).map(([k, label, count]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`relative -mb-px flex items-center gap-2 px-1 pb-3 text-[12.5px] font-semibold transition-colors first:mr-5 ${
              tab === k ? 'text-brass-300' : 'text-white/55 hover:text-white/80'
            }`}
          >
            {label}
            {count !== null && <span className={`rounded-md px-1.5 py-px text-[10px] ${tab === k ? 'bg-brass-400/15' : 'bg-white/8'}`}>{count}</span>}
            {tab === k && <motion.span layoutId="home-tab" className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-brass-300" />}
          </button>
        ))}
      </div>
      <div className="-mx-2 mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {tab === 'rooms' ? (
          <RoomsList rooms={rooms} active={active} onHover={onHover} onPick={onPick} />
        ) : sold ? (
          <div className="rounded-2xl border border-white/10 p-4">
            <p className="text-[13px] text-white/70">This home is sold.</p>
            {info.freeOn !== null && (
              <button onClick={onFreeFloor} className="mt-3 h-10 w-full rounded-xl border border-brass-300/50 text-[12.5px] font-semibold text-brass-300 hover:bg-brass-300 hover:text-ink-950">
                Same home free on floor {info.freeOn} →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="text-[11.5px] text-white/60">Home {info.unit.id}</span>
              <span className="font-display text-[22px] text-white tabular-nums">{formatINR(info.unit.price)}</span>
            </div>
            <p className="-mt-3 text-right text-[11px] text-white/45 tabular-nums">
              {rupees.format(Math.round(info.unit.price / info.type.carpetArea))} per sq ft
            </p>
            <button
              type="button"
              onClick={() => useVisit.getState().show(info.unit.id)}
              className="h-10 w-full rounded-xl bg-brass-400 text-[12.5px] font-bold text-ink-950 transition-colors hover:bg-brass-300"
            >
              Book a visit to this home
            </button>
          </div>
        )}
        <IllustrationNote className="mt-4 px-1" />
        <LegalLine className="mt-1.5 px-1" />
      </div>
    </div>
  );
}

const PANEL_ICON = {
  home: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
      <path d="M2.5 14V6.5L8 2l5.5 4.5V14z" />
      <path d="M6.3 14v-4h3.4v4" strokeLinecap="round" />
    </svg>
  ),
  rooms: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
      <path d="M2.5 8h5.5V2.5M8 8v5.5M10.5 8h3" />
    </svg>
  ),
  price: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 3h7M4.5 6h7M6.5 3c2.4 0 3.6 1 3.6 3s-1.4 3-3.6 3h-2l5 4.5" />
    </svg>
  ),
};

/**
 * The dollhouse page's left panel, in the floor page's style: folding glass
 * sections for the home at a glance, its rooms, and its price.
 */
export function HomeSections({
  info,
  rooms,
  active,
  onHover,
  onPick,
  onFreeFloor,
}: {
  info: HomeInfo;
  rooms: LayoutRoom[];
  active: number | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onFreeFloor: () => void;
}) {
  const { unit, type } = info;
  const sold = unit.status === 'sold';
  return (
    <div className="scroll-thin -mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-2">
      <Section icon={PANEL_ICON.home} title={`Home ${unit.id}`} aside={<Chip status={unit.status} />}>
        <p className="text-[10.5px] font-semibold tracking-[0.18em] text-white/60 uppercase">
          {info.towerName} · Floor {unit.floorNumber}
        </p>
        <p className="mt-1 font-display text-[24px] leading-tight text-white">{type.name}</p>
        <p className="mt-0.5 text-[12px] text-white/70">
          {info.side} · faces {info.facing}
        </p>
        <dl className="mt-3 grid grid-cols-[1.4fr_1fr_1fr] gap-1.5">
          {[
            ['Carpet', formatArea(type.carpetArea)],
            ['Beds', String(type.beds)],
            ['Baths', String(type.baths)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-white/10 bg-black/15 px-2.5 py-2">
              <dt className="text-[9.5px] tracking-[0.14em] text-white/60 uppercase">{k}</dt>
              <dd className="mt-0.5 text-[13px] font-semibold whitespace-nowrap text-white tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section icon={PANEL_ICON.rooms} title="Rooms" aside={<span className="text-[11px] text-white/60 tabular-nums">{rooms.length}</span>}>
        <div className="-mx-1.5">
          <RoomsList rooms={rooms} active={active} onHover={onHover} onPick={onPick} />
        </div>
        <p className="mt-2 px-1 text-[10.5px] text-white/50">Tap a room to see it in the 3D home</p>
      </Section>

      <Section icon={PANEL_ICON.price} title="Price">
        {sold ? (
          <div>
            <p className="text-[13px] text-white/75">This home is sold.</p>
            {info.freeOn !== null && (
              <button onClick={onFreeFloor} className="mt-3 h-10 w-full rounded-xl border border-brass-300/50 text-[12.5px] font-semibold text-brass-300 hover:bg-brass-300 hover:text-ink-950">
                Same home free on floor {info.freeOn} →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline justify-between">
                <span className="text-[11.5px] text-white/65">Home {unit.id}</span>
                <span className="font-display text-[22px] text-white tabular-nums">{formatINR(unit.price)}</span>
              </div>
              <p className="text-right text-[11px] text-white/55 tabular-nums">{rupees.format(Math.round(unit.price / type.carpetArea))} per sq ft</p>
            </div>
            <button
              type="button"
              onClick={() => useVisit.getState().show(unit.id)}
              className="h-10 w-full rounded-xl bg-brass-400 text-[12.5px] font-bold text-ink-950 transition-colors hover:bg-brass-300"
            >
              Book a visit to this home
            </button>
          </div>
        )}
      </Section>
      <p className="px-1 pt-1 text-[10px] text-white/45">Sample availability and prices</p>
      <IllustrationNote className="px-1" />
      <LegalLine className="px-1" />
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
    <div className={`glass rounded-2xl p-3 ${className}`}>
      <svg viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`} className="mx-auto block max-h-[150px] w-full" onPointerLeave={() => onHover(null)}>
        {all.map((r, i) => (
          <path
            key={i}
            d={path(r.outline)}
            fill={active === i ? 'rgba(240,207,150,.55)' : r.kind === 'outdoor' ? 'rgba(126,165,99,.25)' : 'rgba(255,255,255,.08)'}
            stroke="rgba(255,255,255,.45)"
            strokeWidth={0.35}
            className="cursor-pointer transition-[fill] duration-200"
            onPointerEnter={() => onHover(i)}
            onClick={() => onPick(i)}
          />
        ))}
        {(layout.solids ?? []).map((s, i) => (
          <rect key={`w${i}`} x={s.x} y={s.y} width={s.w} height={s.h} fill="rgba(255,255,255,.4)" pointerEvents="none" />
        ))}
        {/* The front door, in brass. */}
        {layout.openings
          .filter((o) => o.kind === 'entry')
          .map((o, i) => (
            <line key={`e${i}`} x1={o.a[0]} y1={o.a[1]} x2={o.b[0]} y2={o.b[1]} stroke="#e3b873" strokeWidth={1.4} strokeLinecap="round" pointerEvents="none" />
          ))}
      </svg>
      <p className="mt-2 flex justify-between text-[10px] text-white/50 tabular-nums">
        <span>
          <span className="text-brass-300">━</span> Entrance
        </span>
        <span>
          {layout.rooms.length} rooms · {layout.outdoor.length} {layout.outdoor.length === 1 ? 'balcony' : 'balconies'}
        </span>
      </p>
    </div>
  );
}
