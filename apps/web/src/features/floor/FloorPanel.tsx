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

const STATUS_LABEL: Record<UnitStatus, string> = { available: 'Available', hold: 'On hold', sold: 'Sold' };
const STATUS_DOT: Record<UnitStatus, string> = {
  available: 'bg-status-available',
  hold: 'bg-status-hold',
  sold: 'bg-white/25',
};
const STATUS_PILL: Record<UnitStatus, string> = {
  available: 'bg-status-available/15 text-status-available',
  hold: 'bg-status-hold/15 text-status-hold',
  sold: 'bg-white/10 text-white/60',
};
const EASE = [0.22, 1, 0.36, 1] as const;

function Pill({ status }: { status: UnitStatus }) {
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${STATUS_PILL[status]}`}>{STATUS_LABEL[status]}</span>;
}

function Arrow({ up, disabled, onClick, label }: { up: boolean; disabled: boolean; onClick: () => void; label: string }) {
  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-white/85 transition-colors hover:border-brass-300/60 hover:text-brass-300 disabled:pointer-events-none disabled:opacity-30"
    >
      <svg width="12" height="12" viewBox="0 0 12 12" className={up ? '' : 'rotate-180'}>
        <path d="M2 7.5 6 3.5l4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function FloorNumber({ n, className }: { n: number; className: string }) {
  return (
    <span className={`relative inline-grid ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={n}
          className="col-start-1 row-start-1"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.25 }}
        >
          {n}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button onClick={onBack} className="group flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-white/70 uppercase transition-colors hover:text-brass-300">
      <span className="transition-transform duration-300 group-hover:-translate-x-0.5">←</span> Back to the tower
    </button>
  );
}

/** What a sold home offers instead. */
function freeText(h: Home) {
  return h.freeOn !== null ? `Free on floor ${h.freeOn}` : 'Sold on every floor';
}

/** Left glass panel: which floor, a way up and down, and the homes on it. */
export function FloorPanel({
  project,
  tower,
  summary,
  plateName,
  homes,
  active,
  onHover,
  onOpen,
  onFloor,
  onBack,
  leaving,
}: {
  project: Project;
  tower: Tower;
  summary: FloorSummary;
  plateName: string;
  homes: Home[];
  active: string | null;
  onHover: (code: string | null) => void;
  onOpen: (h: Home) => void;
  onFloor: (n: number, focus?: string | null) => void;
  onBack: () => void;
  leaving: boolean;
}) {
  const n = summary.floorNumber;
  return (
    <motion.aside
      className="glass-strong absolute top-1/2 left-6 z-20 w-[min(340px,calc(30vw-36px))] min-w-[300px] -translate-y-1/2 rounded-[24px] p-6 lg:left-10 xl:left-16"
      initial={{ opacity: 0, x: -24 }}
      animate={leaving ? { opacity: 0, x: -24 } : { opacity: 1, x: 0 }}
      transition={{ duration: leaving ? 0.35 : 0.7, delay: leaving ? 0 : 0.35, ease: EASE }}
    >
      <BackLink onBack={onBack} />
      <p className="mt-5 text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">
        {project.name} · {tower.name}
      </p>
      <div className="mt-2 flex items-end justify-between">
        <div className="flex items-baseline gap-2.5">
          <span className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">Floor</span>
          <FloorNumber n={n} className="font-display text-[44px] leading-none font-light tabular-nums text-white" />
        </div>
        <div className="mb-0.5 flex gap-1.5">
          <Arrow up={false} label="Floor below" disabled={n <= 1} onClick={() => onFloor(n - 1)} />
          <Arrow up label="Floor above" disabled={n >= tower.floors.length} onClick={() => onFloor(n + 1)} />
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between text-[12px] text-white/60">
        <span>
          {plateName} · {summary.total} homes
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums ${
            summary.available ? 'bg-status-available/15 text-status-available' : 'bg-white/10 text-white/60'
          }`}
        >
          {summary.available ? `${summary.available} available` : 'Sold out'}
        </span>
      </div>
      <div className="mt-4 mb-2 h-px bg-gradient-to-r from-brass-400/60 via-white/10 to-transparent" />

      <ul className="-mx-2" onPointerLeave={() => onHover(null)}>
        {homes.map((h) => {
          const on = active === h.slotCode;
          return (
            <li key={h.id}>
              <button
                onPointerEnter={() => onHover(h.slotCode)}
                onFocus={() => onHover(h.slotCode)}
                onClick={() => onOpen(h)}
                className={`flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors ${on ? 'bg-white/[0.08]' : ''}`}
              >
                <span className={`size-2 shrink-0 rounded-full ${STATUS_DOT[h.status]}`} />
                <span className="w-9 shrink-0 font-display text-[18px] leading-none text-white tabular-nums">{h.slotCode}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-white">{h.type.name}</span>
                  <span className="block truncate text-[11.5px] text-white/55 tabular-nums">
                    {formatArea(h.type.carpetArea)} · {facingShort(h.facing)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  {h.status === 'sold' ? (
                    <span className={`block text-[11.5px] ${h.freeOn !== null ? 'text-brass-300' : 'text-white/45'}`}>
                      {freeText(h)}
                      {h.freeOn !== null && ' →'}
                    </span>
                  ) : (
                    <>
                      <span className="block text-[13px] font-medium text-white tabular-nums">{formatINR(h.price)}</span>
                      <span className={`block text-[11px] ${h.status === 'hold' ? 'text-status-hold' : 'text-white/45'}`}>
                        {h.status === 'hold' ? 'On hold' : 'Available'}
                      </span>
                    </>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3.5">
        <ul className="flex gap-3.5 text-[11px] text-white/60">
          {(['available', 'hold', 'sold'] as UnitStatus[]).map((st) => (
            <li key={st} className="flex items-center gap-1.5">
              <span className={`size-1.5 rounded-full ${STATUS_DOT[st]}`} />
              {STATUS_LABEL[st]}
            </li>
          ))}
        </ul>
        <span className="text-[10px] text-white/35">↑ ↓ keys change floor</span>
      </div>
      <p className="mt-2.5 text-center text-[10px] text-white/35">Sample availability and prices</p>
    </motion.aside>
  );
}

/** Details of one home, and what you can do next. */
export function HomeCard({ home: h, onOpen }: { home: Home; onOpen: (h: Home) => void }) {
  return (
    <div className="glass-strong rounded-[18px] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold tracking-[0.22em] text-white/55 uppercase">Home {h.id}</p>
        <Pill status={h.status} />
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

/** Phones: floor header above the plan, homes in a bottom sheet. */
export function MobileSheet({
  tower,
  summary,
  homes,
  picked,
  onPick,
  onOpen,
  onFloor,
  onBack,
  leaving,
}: {
  project: Project;
  tower: Tower;
  summary: FloorSummary;
  homes: Home[];
  picked: Home | null;
  onPick: (h: Home) => void;
  onOpen: (h: Home) => void;
  onFloor: (n: number, focus?: string | null) => void;
  onBack: () => void;
  leaving: boolean;
}) {
  const n = summary.floorNumber;
  return (
    <>
      <motion.div
        className="absolute inset-x-4 top-[72px] z-20 flex items-center justify-between"
        initial={{ opacity: 0 }}
        animate={{ opacity: leaving ? 0 : 1 }}
        transition={{ duration: 0.5, delay: leaving ? 0 : 0.3 }}
      >
        <button onClick={onBack} aria-label="Back to the tower" className="glass grid size-10 place-items-center rounded-full text-white">
          ←
        </button>
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-semibold tracking-[0.22em] text-white/60 uppercase">{tower.name} · Floor</span>
          <FloorNumber n={n} className="font-display text-[32px] leading-none font-light tabular-nums text-white" />
        </div>
        <div className="flex gap-1.5">
          <Arrow up={false} label="Floor below" disabled={n <= 1} onClick={() => onFloor(n - 1)} />
          <Arrow up label="Floor above" disabled={n >= tower.floors.length} onClick={() => onFloor(n + 1)} />
        </div>
      </motion.div>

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
              <Pill status={picked.status} />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-[15px] font-medium text-white tabular-nums">{picked.status === 'sold' ? freeText(picked) : formatINR(picked.price)}</span>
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
                className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors ${
                  picked?.id === h.id ? 'bg-white/[0.08]' : ''
                }`}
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
    </>
  );
}
