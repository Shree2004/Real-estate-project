import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  facingShort,
  formatArea,
  formatINR,
  type FloorSummary,
  type Project,
  type Tower,
  type UnitStatus,
} from '@re/shared';

export type Home = FloorSummary['units'][number] & {
  side: string;
  facing: string;
  /** For a sold home: nearest floor where the same home is still available. */
  freeOn: number | null;
};

export const STATUS_LABEL: Record<UnitStatus, string> = { available: 'Available', hold: 'On hold', sold: 'Sold' };
export const STATUS_DOT: Record<UnitStatus, string> = {
  available: 'bg-status-available',
  hold: 'bg-status-hold',
  sold: 'bg-white/30',
};
const STATUS_CHIP: Record<UnitStatus, string> = {
  available: 'bg-status-available/14 text-status-available',
  hold: 'bg-status-hold/14 text-status-hold',
  sold: 'bg-white/8 text-white/55',
};
const RING: Record<UnitStatus, string> = { available: '#6fd6b0', hold: '#f2b86b', sold: '#7d869b' };
const EASE = [0.22, 1, 0.36, 1] as const;

export function Chip({ status }: { status: UnitStatus }) {
  return <span className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${STATUS_CHIP[status]}`}>{STATUS_LABEL[status]}</span>;
}

function Chevron({ dir, className = '' }: { dir: 'up' | 'down' | 'left' | 'right'; className?: string }) {
  const rot = { up: 0, right: 90, down: 180, left: 270 }[dir];
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" className={className} style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RoundButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 transition-colors hover:border-brass-300/60 hover:text-brass-300 disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Closes when you click anywhere else. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  return { open, setOpen, ref };
}

function FloorNumber({ n, className }: { n: number; className: string }) {
  return (
    <span className={`relative inline-grid ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={n}
          className="col-start-1 row-start-1"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22 }}
        >
          {n}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

// ---------------------------------------------------------------- toolbar

export function TowerPicker({ towers, tower, onPick, compact }: { towers: Tower[]; tower: Tower; onPick: (t: Tower) => void; compact?: boolean }) {
  const p = usePopover();
  return (
    <div ref={p.ref} className="relative">
      <button
        onClick={() => p.setOpen(!p.open)}
        className={`flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] text-left transition-colors hover:border-white/20 ${compact ? 'h-9 px-2.5' : 'h-11 px-3.5'}`}
      >
        <span className="grid size-6 place-items-center rounded-md bg-brass-400/15 text-[11px] font-bold text-brass-300">{tower.name.replace('Tower ', '')}</span>
        {!compact && (
          <span className="leading-tight">
            <span className="block text-[12.5px] font-semibold text-white">{tower.name}</span>
            <span className="block text-[10.5px] text-white/50">{tower.floors.length} floors</span>
          </span>
        )}
        <Chevron dir="down" className="ml-0.5 text-white/50" />
      </button>
      <AnimatePresence>
        {p.open && (
          <motion.ul
            className={`glass-strong absolute top-full z-40 mt-2 w-52 rounded-2xl p-1.5 ${compact ? 'right-0' : 'left-0'}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
          >
            {towers.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => {
                    p.setOpen(false);
                    onPick(t);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.07] ${t.id === tower.id ? 'text-brass-300' : 'text-white'}`}
                >
                  {t.name}
                  <span className="text-[11px] text-white/45">{t.floors.length} floors</span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

export function FloorPager({ n, total, onFloor, compact }: { n: number; total: number; onFloor: (m: number) => void; compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex items-baseline gap-1.5 text-white/55">
        <span className={compact ? 'text-[11px]' : 'text-[12px]'}>Floor</span>
        <FloorNumber n={n} className={`font-display leading-none text-white tabular-nums ${compact ? 'text-[22px]' : 'text-[26px]'}`} />
        <span className={compact ? 'text-[11px]' : 'text-[12px]'}>of {total}</span>
      </span>
      <span className="flex gap-1.5">
        <RoundButton label="Floor below" disabled={n <= 1} onClick={() => onFloor(n - 1)}>
          <Chevron dir="down" />
        </RoundButton>
        <RoundButton label="Floor above" disabled={n >= total} onClick={() => onFloor(n + 1)}>
          <Chevron dir="up" />
        </RoundButton>
      </span>
    </div>
  );
}

function Filters({ shown, onToggle, onReset }: { shown: Set<UnitStatus>; onToggle: (s: UnitStatus) => void; onReset: () => void }) {
  const p = usePopover();
  const n = 3 - shown.size;
  return (
    <div ref={p.ref} className="relative">
      <button
        onClick={() => p.setOpen(!p.open)}
        className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[12.5px] font-medium text-white/85 transition-colors hover:border-white/20"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" className="text-white/60">
          <path d="M2 3.5h10M4 7h6M6 10.5h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        Filters
        {n > 0 && <span className="grid size-4.5 place-items-center rounded-full bg-brass-400 text-[10px] font-bold text-ink-950">{n}</span>}
        <Chevron dir="down" className="text-white/45" />
      </button>
      <AnimatePresence>
        {p.open && (
          <motion.div
            className="glass-strong absolute top-full right-0 z-40 mt-2 w-56 rounded-2xl p-3"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
          >
            <p className="px-1 text-[10px] font-semibold tracking-[0.2em] text-white/50 uppercase">Show homes</p>
            <ul className="mt-2">
              {(['available', 'hold', 'sold'] as UnitStatus[]).map((st) => (
                <li key={st}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1.5 text-[13px] text-white hover:bg-white/[0.05]">
                    <input type="checkbox" checked={shown.has(st)} onChange={() => onToggle(st)} className="size-3.5 accent-[#e3b873]" />
                    <span className={`size-2 rounded-full ${STATUS_DOT[st]}`} />
                    {STATUS_LABEL[st]}
                  </label>
                </li>
              ))}
            </ul>
            <button onClick={onReset} className="mt-2 px-1 text-[11.5px] font-medium text-brass-300">
              Show all
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Toolbar({
  towers,
  tower,
  n,
  onFloor,
  onTower,
  shown,
  onToggleStatus,
  onResetStatus,
}: {
  towers: Tower[];
  tower: Tower;
  n: number;
  onFloor: (m: number) => void;
  onTower: (t: Tower) => void;
  shown: Set<UnitStatus>;
  onToggleStatus: (s: UnitStatus) => void;
  onResetStatus: () => void;
}) {
  return (
    <div className="flex h-[72px] shrink-0 items-center gap-4 px-6">
      <TowerPicker towers={towers} tower={tower} onPick={onTower} />
      <span className="h-7 w-px bg-white/10" />
      <FloorPager n={n} total={tower.floors.length} onFloor={onFloor} />
      <div className="ml-auto flex items-center gap-3">
        <ul className="hidden items-center gap-3.5 text-[11.5px] text-white/60 xl:flex">
          {(['available', 'hold', 'sold'] as UnitStatus[]).map((st) => (
            <li key={st} className="flex items-center gap-1.5">
              <span className={`size-1.5 rounded-full ${STATUS_DOT[st]}`} />
              {STATUS_LABEL[st]}
            </li>
          ))}
        </ul>
        <Filters shown={shown} onToggle={onToggleStatus} onReset={onResetStatus} />
        <a
          href="#"
          className="flex h-10 items-center rounded-xl bg-brass-400 px-4 text-[12px] font-bold tracking-[0.06em] text-ink-950 transition-colors hover:bg-brass-300"
        >
          Book a visit
        </a>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- sidebar

function HomeTile({ h, on, onHover, onOpen }: { h: Home; on: boolean; onHover: (c: string | null) => void; onOpen: (h: Home) => void }) {
  return (
    <button
      onPointerEnter={() => onHover(h.slotCode)}
      onFocus={() => onHover(h.slotCode)}
      onClick={() => onOpen(h)}
      className={`w-full rounded-2xl border p-3.5 text-left transition-colors ${
        on ? 'border-brass-300/45 bg-white/[0.07]' : 'border-white/8 bg-white/[0.025] hover:border-white/15'
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-white/55 tabular-nums">
          {h.type.name} · {formatArea(h.type.carpetArea)}
        </span>
        <Chip status={h.status} />
      </span>
      <span className="mt-1 block font-display text-[19px] leading-tight text-white">Home {h.id}</span>
      <span className="mt-2.5 flex items-center gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-white/12 bg-white/[0.04] text-[9.5px] font-bold text-white/75">
          {facingShort(h.facing)}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[12px] text-white/85">{h.side}</span>
          <span className="block text-[10.5px] text-white/45">Faces {h.facing}</span>
        </span>
        {h.status === 'sold' ? (
          h.freeOn !== null ? (
            <span className="shrink-0 text-[11.5px] font-medium text-brass-300">Free on {h.freeOn} →</span>
          ) : (
            <span className="shrink-0 text-[11.5px] text-white/40">Sold out</span>
          )
        ) : (
          <span className="shrink-0 text-[14px] font-semibold text-white tabular-nums">{formatINR(h.price)}</span>
        )}
      </span>
    </button>
  );
}

/** Left panel: brand, the homes on this floor as cards, and quick filters by type. */
export function Sidebar({
  project,
  tower,
  summary,
  plateName,
  homes,
  active,
  types,
  onHover,
  onOpen,
  onBack,
  onToggleType,
  onClearTypes,
}: {
  project: Project;
  tower: Tower;
  summary: FloorSummary;
  plateName: string;
  homes: Home[];
  active: string | null;
  /** Home types on this floor, and whether each is picked. */
  types: { id: string; name: string; on: boolean }[];
  onHover: (code: string | null) => void;
  onOpen: (h: Home) => void;
  onBack: () => void;
  onToggleType: (id: string) => void;
  onClearTypes: () => void;
}) {
  const [tab, setTab] = useState<'all' | 'open'>('all');
  const open = homes.filter((h) => h.status === 'available');
  const list = tab === 'all' ? homes : open;
  return (
    <div className="flex h-full w-[304px] flex-col p-5">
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
      <button
        onClick={onBack}
        className="group mt-6 flex items-center gap-2 self-start text-[10.5px] font-semibold tracking-[0.2em] text-white/65 uppercase transition-colors hover:text-brass-300"
      >
        <span className="transition-transform duration-300 group-hover:-translate-x-0.5">←</span> Back to the tower
      </button>

      <div className="mt-5 flex border-b border-white/10">
        {(
          [
            ['all', 'All homes', homes.length],
            ['open', 'Available', open.length],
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
            <span className={`rounded-md px-1.5 py-px text-[10px] ${tab === k ? 'bg-brass-400/15' : 'bg-white/8'}`}>{count}</span>
            {tab === k && <motion.span layoutId="floor-tab" className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-brass-300" />}
          </button>
        ))}
      </div>
      <p className="mt-3 flex justify-between text-[11px] text-white/45">
        <span>
          {tower.name} · {plateName}
        </span>
        <span>
          {summary.available} of {summary.total} free
        </span>
      </p>

      <div className="-mx-1 mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto px-1 pb-2" onPointerLeave={() => onHover(null)}>
        {list.map((h) => (
          <HomeTile key={h.id} h={h} on={active === h.slotCode} onHover={onHover} onOpen={onOpen} />
        ))}
        {!list.length && <p className="rounded-2xl border border-white/8 px-4 py-6 text-center text-[12.5px] text-white/50">No homes available on this floor</p>}
      </div>

      <div className="mt-3 border-t border-white/10 pt-4">
        <div className="flex items-center justify-between">
          <p className="text-[12.5px] font-semibold text-white">Home types</p>
          {types.some((t) => t.on) && (
            <button onClick={onClearTypes} className="text-[11.5px] font-medium text-brass-300">
              Clear
            </button>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {types.map((t) => (
            <button
              key={t.id}
              onClick={() => onToggleType(t.id)}
              className={`rounded-lg border px-2.5 py-1 text-[11.5px] transition-colors ${
                t.on ? 'border-brass-300/60 bg-brass-400/15 text-brass-300' : 'border-white/10 bg-white/[0.04] text-white/70 hover:text-white'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>
        <p className="mt-4 text-[10px] text-white/35">Sample availability and prices</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- on the plan

/** A home's marker on the plan, like a pin: its code in a ring of its status colour. */
export function Marker({
  h,
  on,
  dim,
  small,
  onHover,
  onPick,
}: {
  h: Home;
  on: boolean;
  dim: boolean;
  small: boolean;
  onHover: (c: string | null) => void;
  onPick: (h: Home) => void;
}) {
  return (
    <button
      aria-label={`Home ${h.id}, ${h.type.name}, ${STATUS_LABEL[h.status]}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(h.slotCode)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(null)}
      onClick={() => onPick(h)}
      className="absolute flex flex-col items-center text-center leading-none whitespace-nowrap transition-[transform,opacity] duration-300"
      style={{ transform: `translate(-50%,-50%) scale(${on ? 1.06 : 1})`, opacity: dim ? 0.4 : 1, textShadow: '0 1px 8px rgba(5,10,22,.65)' }}
    >
      <span className={`font-display font-light transition-colors duration-300 ${on ? 'text-brass-300' : 'text-white'}`} style={{ fontSize: small ? 17 : 30 }}>
        {h.slotCode}
      </span>
      {small ? (
        <span className="mt-1 h-[3px] w-3.5 rounded-full" style={{ background: RING[h.status] }} />
      ) : (
        <>
          <span className="mt-1.5 text-[10px] font-medium text-white/80">{h.type.name}</span>
          <span className="mt-1 text-[9.5px] text-white/60 tabular-nums">{formatArea(h.type.carpetArea)}</span>
          <span className="mt-1.5 text-[8.5px] font-bold tracking-[0.2em] uppercase" style={{ color: RING[h.status] }}>
            {STATUS_LABEL[h.status]}
          </span>
        </>
      )}
    </button>
  );
}

/** Details of one home, and what you can do next. */
export function HomeCard({ home: h, onOpen }: { home: Home; onOpen: (h: Home) => void }) {
  return (
    <div className="glass-strong rounded-[18px] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold tracking-[0.22em] text-white/55 uppercase">Home {h.id}</p>
        <Chip status={h.status} />
      </div>
      <p className="mt-1.5 font-display text-[22px] leading-tight font-light text-white">{h.type.name}</p>
      <p className="text-[11.5px] text-white/55">
        {h.side} · faces {h.facing}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
        <div>
          <dt className="text-[9.5px] tracking-[0.12em] text-white/55 uppercase">Carpet</dt>
          <dd className="text-[13px] font-medium text-white tabular-nums">{formatArea(h.type.carpetArea)}</dd>
        </div>
        <div>
          <dt className="text-[9.5px] tracking-[0.12em] text-white/55 uppercase">Beds · Baths</dt>
          <dd className="text-[13px] font-medium text-white tabular-nums">
            {h.type.beds} · {h.type.baths}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[9.5px] tracking-[0.12em] text-white/55 uppercase">Price</dt>
          <dd className="text-[13px] font-medium text-white tabular-nums">{h.status === 'sold' ? '—' : formatINR(h.price)}</dd>
        </div>
      </dl>
      {h.status === 'sold' ? (
        h.freeOn !== null ? (
          <button
            onClick={() => onOpen(h)}
            className="group mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-brass-300/50 text-[12.5px] font-semibold text-brass-300 transition-colors hover:bg-brass-300 hover:text-ink-950"
          >
            Same home free on floor {h.freeOn}
            <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
          </button>
        ) : (
          <p className="mt-3 text-center text-[12px] text-white/50">This home is sold on every floor</p>
        )
      ) : (
        <button
          onClick={() => onOpen(h)}
          className="group mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brass-400 text-[12.5px] font-semibold text-ink-950 shadow-[0_10px_28px_-12px_rgba(227,184,115,.75)] transition-colors hover:bg-brass-300"
        >
          View home
          <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- phones

/** Phones: homes in a bottom sheet; tap to pick, tap again to open. */
export function MobileSheet({
  summary,
  homes,
  picked,
  onPick,
  onOpen,
  leaving,
}: {
  summary: FloorSummary;
  homes: Home[];
  picked: Home | null;
  onPick: (h: Home) => void;
  onOpen: (h: Home) => void;
  leaving: boolean;
}) {
  return (
    <motion.div
      className="glass-strong absolute inset-x-2 z-30 rounded-[22px] p-3"
      style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      initial={{ opacity: 0, y: 40 }}
      animate={leaving ? { opacity: 0, y: 40 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: leaving ? 0 : 0.35, ease: EASE }}
    >
      {picked ? (
        <div className="px-1 pb-1">
          <div className="flex items-center gap-2">
            <span className="font-display text-[26px] leading-none text-white">{picked.slotCode}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium text-white">{picked.type.name}</p>
              <p className="truncate text-[11.5px] text-white/55 tabular-nums">
                {formatArea(picked.type.carpetArea)} · {picked.type.beds} bed · faces {facingShort(picked.facing)}
              </p>
            </div>
            <Chip status={picked.status} />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-[15px] font-medium text-white tabular-nums">
              {picked.status === 'sold' ? (picked.freeOn !== null ? `Free on floor ${picked.freeOn}` : 'Sold on every floor') : formatINR(picked.price)}
            </span>
            {(picked.status !== 'sold' || picked.freeOn !== null) && (
              <button onClick={() => onOpen(picked)} className="ml-auto h-10 rounded-full bg-brass-400 px-4 text-[13px] font-semibold text-ink-950">
                {picked.status === 'sold' ? `Go to floor ${picked.freeOn} →` : 'View home →'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="px-1 pb-1 text-[13px] text-white/70">
          Tap a home on the plan · {summary.available ? `${summary.available} of ${summary.total} available` : 'sold out'}
        </p>
      )}
      <ul className="mt-2 border-t border-white/10 pt-1">
        {homes.map((h) => (
          <li key={h.id}>
            <button
              onClick={() => onPick(h)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors ${picked?.id === h.id ? 'bg-white/[0.08]' : ''}`}
            >
              <span className={`size-2 shrink-0 rounded-full ${STATUS_DOT[h.status]}`} />
              <span className="w-7 shrink-0 font-display text-[17px] leading-none text-white">{h.slotCode}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                {h.type.name} <span className="text-white/50">· {formatArea(h.type.carpetArea)}</span>
              </span>
              <span className={`shrink-0 text-[12.5px] tabular-nums ${h.status === 'sold' ? 'text-white/45' : 'text-white'}`}>
                {h.status === 'sold' ? 'Sold' : formatINR(h.price)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}
