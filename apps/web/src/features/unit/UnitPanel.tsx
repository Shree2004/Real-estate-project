import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { bounds, formatArea, formatINR, roomSize, type LayoutRoom, type Project, type Pt, type Unit, type UnitLayout, type UnitType } from '@re/shared';
import { Chip } from '../floor/FloorPanel';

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

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between">
        <span className="text-[11.5px] text-white/60">{label}</span>
        <span className="text-[13px] font-medium text-white tabular-nums">{show}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full accent-[#e3b873]"
      />
    </label>
  );
}

/** Monthly instalment on a home loan, with the usual levers. */
export function Emi({ price }: { price: number }) {
  const [down, setDown] = useState(20);
  const [rate, setRate] = useState(8.5);
  const [years, setYears] = useState(20);
  const loan = price * (1 - down / 100);
  const r = rate / 1200;
  const n = years * 12;
  const emi = (loan * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const interest = emi * n - loan;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-brass-300/25 bg-brass-400/[0.07] px-4 py-3.5">
        <p className="text-[10px] font-semibold tracking-[0.2em] text-white/55 uppercase">Monthly EMI</p>
        <p className="mt-1 font-display text-[28px] leading-none text-white tabular-nums">{rupees.format(Math.round(emi))}</p>
        <p className="mt-1.5 text-[11.5px] text-white/55 tabular-nums">
          Loan {formatINR(loan)} · interest {formatINR(interest)} over {years} yrs
        </p>
      </div>
      <Slider label="Down payment" value={down} min={10} max={60} step={5} show={`${down}% · ${formatINR((price * down) / 100)}`} onChange={setDown} />
      <Slider label="Interest rate" value={rate} min={6.5} max={12} step={0.1} show={`${rate.toFixed(1)}%`} onChange={setRate} />
      <Slider label="Loan term" value={years} min={5} max={30} step={1} show={`${years} years`} onChange={setYears} />
      <p className="text-[10.5px] text-white/40">Indicative only; the bank sets the final terms.</p>
    </div>
  );
}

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
            ['price', sold ? 'Price' : 'Price & EMI', null],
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
              <span className="text-[11.5px] text-white/60">Price</span>
              <span className="font-display text-[22px] text-white tabular-nums">{formatINR(info.unit.price)}</span>
            </div>
            <p className="-mt-3 text-right text-[11px] text-white/45 tabular-nums">
              {rupees.format(Math.round(info.unit.price / info.type.carpetArea))} per sq ft
            </p>
            <Emi price={info.unit.price} />
          </div>
        )}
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
      </svg>
      <p className="mt-2 flex justify-between text-[10px] text-white/50 tabular-nums">
        <span>Plan</span>
        <span>
          {layout.rooms.length} rooms · {layout.outdoor.length} {layout.outdoor.length === 1 ? 'balcony' : 'balconies'}
        </span>
      </p>
    </div>
  );
}
