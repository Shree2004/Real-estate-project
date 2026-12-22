import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { floorSummary, formatArea, formatINR, type Project, type Tower, type UnitStatus } from '@re/shared';
import { useViewer } from '../../store/viewer';
import { TimeToggle } from './TimeToggle';
import { LegalLine } from '../../components/Legal';

const STATUS_LABEL: Record<UnitStatus, string> = { available: 'Available', hold: 'On hold', sold: 'Sold' };
const STATUS_BG: Record<UnitStatus, string> = {
  available: 'bg-status-available',
  hold: 'bg-status-hold',
  sold: 'bg-white/20',
};

const fadeSwap = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.18 },
};

/**
 * The floor to show: the hovered one, else the last one hovered, so its details stay in the
 * card after the pointer moves off the building. A click off the building, or turning to
 * another tower, brings back the tower's own summary.
 */
function useShownFloor(towerId: string) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const last = useViewer((s) => s.detailsFloor);
  const clear = useViewer((s) => s.clearDetails);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    clear();
  }, [towerId, clear]);
  return hovered ?? last;
}

type Summary = NonNullable<ReturnType<typeof floorSummary>>;

function Availability({ s }: { s: Summary }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap tabular-nums ${
        s.available ? 'bg-status-available/15 text-status-available' : 'bg-white/10 text-white/60'
      }`}
    >
      {s.available ? `${s.available} of ${s.total} available` : s.units.some((u) => u.status === 'hold') ? 'None available' : 'Sold out'}
    </span>
  );
}

function UnitBars({ s }: { s: Summary }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${s.units.length}, minmax(0, 1fr))` }}>
      {s.units.map((u) => (
        <div key={u.id} className="min-w-0" title={`${u.slotCode} · ${u.type.name} · ${STATUS_LABEL[u.status]}`}>
          <div className={`h-[3px] rounded-full transition-colors duration-300 ${STATUS_BG[u.status]}`} />
          <div className="mt-1.5 truncate text-[10.5px] text-white/60">
            <span className="text-white/80">{u.slotCode}</span> {u.type.name.replace(' + Study', '+')}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Floor number that cross-fades when it changes, without re-mounting the card. */
function FloorNumber({ n, className }: { n: number; className: string }) {
  return (
    <span className={`relative inline-grid ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={n} {...fadeSwap} className="col-start-1 row-start-1">
          {n}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Left glass card: intro, then the hovered floor's homes. */
export function FloorDetails({ project, tower, onOpen }: { project: Project; tower: Tower; onOpen: (n: number) => void }) {
  const floor = useShownFloor(tower.id);
  const s = floor !== null ? floorSummary(project, tower.id, floor) : null;
  const open = useMemo(() => project.units.filter((u) => u.towerId === tower.id && u.status === 'available'), [project, tower.id]);
  const from = open.length ? formatINR(Math.min(...open.map((u) => u.price))) : null;

  return (
    <>
      {/* Desktop and tablet. Fixed body height, so the card never jumps. */}
      <aside className="glass-strong pointer-events-auto absolute top-1/2 left-10 z-20 hidden w-[320px] -translate-y-1/2 rounded-[24px] p-6 md:block lg:left-16 xl:left-20">
        <p className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">
          {project.name} · {tower.name}
        </p>
        <h1 className="mt-2.5 font-display text-[28px] leading-[1.1] font-light text-white">
          Choose your <em className="text-brass-300">floor</em>
        </h1>
        <div className="mt-4 mb-4 h-px bg-gradient-to-r from-brass-400/60 via-white/10 to-transparent" />

        <div className="relative h-[232px]">
          <AnimatePresence initial={false}>
            {s ? (
              <motion.div key="floor" {...fadeSwap} className="absolute inset-0 flex flex-col">
                <div className="flex items-end justify-between">
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">Floor</span>
                    <FloorNumber n={s.floorNumber} className="font-display text-[40px] leading-none font-light tabular-nums text-white" />
                  </div>
                  <span className="mb-1">
                    <Availability s={s} />
                  </span>
                </div>
                <div className="mt-4">
                  <UnitBars s={s} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
                  <div>
                    <dt className="text-[10px] tracking-[0.12em] text-white/60 uppercase">Carpet from</dt>
                    <dd className="mt-0.5 text-[14px] font-medium tabular-nums text-white">{formatArea(s.minArea)}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] tracking-[0.12em] text-white/60 uppercase">Price from</dt>
                    <dd className="mt-0.5 text-[14px] font-medium tabular-nums text-white">
                      {s.minPrice !== null ? formatINR(s.minPrice) : '—'}
                    </dd>
                  </div>
                </dl>
                <button
                  onClick={() => onOpen(s.floorNumber)}
                  className="group mt-auto flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brass-400 text-[13px] font-semibold text-ink-950 shadow-[0_10px_28px_-12px_rgba(227,184,115,.75)] transition-colors hover:bg-brass-300"
                >
                  Open floor {s.floorNumber}
                  <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
                </button>
              </motion.div>
            ) : (
              <motion.div key="idle" {...fadeSwap} className="absolute inset-0 flex flex-col">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-display text-[40px] leading-none font-light tabular-nums text-white">{open.length}</span>
                  <span className="text-[13px] text-white/70">homes available</span>
                </div>
                <p className="mt-2 text-[12.5px] text-white/55">
                  {tower.floors.length} floors{from && <> · from {from}</>}
                </p>
                <ul className="mt-4 flex gap-4 text-[11.5px] text-white/65">
                  {(['available', 'hold', 'sold'] as UnitStatus[]).map((st) => (
                    <li key={st} className="flex items-center gap-1.5">
                      <span className={`size-1.5 rounded-full ${STATUS_BG[st]}`} />
                      {STATUS_LABEL[st]}
                    </li>
                  ))}
                </ul>
                <div className="mt-auto flex h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[12.5px] text-white/60">
                  Point to a floor on the tower
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <p className="mt-3 text-center text-[10px] text-white/35">Sample availability and prices</p>
      </aside>

      {/* Desktop: time of day, bottom right */}
      <TimeToggle className="pointer-events-auto absolute right-8 bottom-7 z-20 hidden w-[300px] backdrop-blur-md md:flex lg:right-10" />

      {/* Phones: a bottom sheet with the tapped floor's details. */}
      <div
        className="glass-strong pointer-events-auto absolute inset-x-2 z-30 rounded-[22px] p-3.5 md:hidden"
        style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        {s ? (
          <div className="px-1">
            <div className="flex items-center gap-3">
              <div className="flex items-baseline gap-2">
                <span className="text-[10px] font-semibold tracking-[0.22em] text-white/55 uppercase">Floor</span>
                <FloorNumber n={s.floorNumber} className="font-display text-[32px] leading-none font-light tabular-nums text-white" />
              </div>
              <Availability s={s} />
              <button
                onClick={() => onOpen(s.floorNumber)}
                className="ml-auto h-10 shrink-0 rounded-full bg-brass-400 px-4 text-[13px] font-semibold text-ink-950"
              >
                Open →
              </button>
            </div>
            <div className="mt-3">
              <UnitBars s={s} />
            </div>
            <p className="mt-2.5 text-[12px] text-white/65 tabular-nums">
              From {formatArea(s.minArea)}
              {s.minPrice !== null && <> · {formatINR(s.minPrice)} onwards</>}
            </p>
          </div>
        ) : (
          <div className="flex items-baseline justify-between px-1">
            <p className="text-[14px] font-medium text-white">Tap a floor on the tower</p>
            <p className="text-[12px] text-white/60">
              {open.length} homes{from ? ` · from ${from}` : ''}
            </p>
          </div>
        )}
        <TimeToggle className="mt-3" />
        <LegalLine className="mt-2.5 px-1 text-center" />
      </div>
    </>
  );
}
