import { AnimatePresence, motion } from 'motion/react';
import { floorSummary, formatArea, formatINR, type Project, type Tower, type UnitStatus } from '@re/shared';
import { useViewer } from '../../store/viewer';
import { TimeToggle } from './TimeToggle';

const STATUS_LABEL: Record<UnitStatus, string> = { available: 'Available', hold: 'On hold', sold: 'Sold' };
const STATUS_BG: Record<UnitStatus, string> = {
  available: 'bg-status-available',
  hold: 'bg-status-hold',
  sold: 'bg-white/20',
};

const swap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
};

/** Left glass card: intro, then the hovered floor's homes. */
export function FloorDetails({ project, tower, onOpen }: { project: Project; tower: Tower; onOpen: (n: number) => void }) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const s = hovered !== null ? floorSummary(project, tower.id, hovered) : null;
  const towerUnits = project.units.filter((u) => u.towerId === tower.id);
  const open = towerUnits.filter((u) => u.status === 'available');
  const from = open.length ? formatINR(Math.min(...open.map((u) => u.price))) : null;

  return (
    <>
      {/* Desktop and tablet */}
      <aside className="glass pointer-events-auto absolute top-1/2 left-10 z-20 hidden w-[320px] -translate-y-1/2 rounded-[24px] p-6 md:block lg:left-16 xl:left-20">
        <p className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">
          {project.name} · {tower.name}
        </p>
        <h1 className="mt-2.5 font-display text-[28px] leading-[1.1] font-light text-white">
          Choose your <em className="text-brass-300">floor</em>
        </h1>
        <div className="mt-4 mb-4 h-px bg-gradient-to-r from-brass-400/60 via-white/10 to-transparent" />

        <AnimatePresence mode="wait" initial={false}>
          {s ? (
            <motion.div key={s.floorNumber} {...swap}>
              <div className="flex items-end justify-between">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">Floor</span>
                  <span className="font-display text-[40px] leading-none font-light tabular-nums text-white">{s.floorNumber}</span>
                </div>
                <span
                  className={`mb-1 rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums ${
                    s.available ? 'bg-status-available/15 text-status-available' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {s.available ? `${s.available} of ${s.total} available` : 'Sold out'}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-1.5">
                {s.units.map((u) => (
                  <div key={u.id} className="min-w-0" title={`${u.slotCode} · ${u.type.name} · ${STATUS_LABEL[u.status]}`}>
                    <div className={`h-[3px] rounded-full ${STATUS_BG[u.status]}`} />
                    <div className="mt-1.5 truncate text-[10.5px] text-white/50">
                      <span className="text-white/80">{u.slotCode}</span> {u.type.name.replace(' + Study', '+')}
                    </div>
                  </div>
                ))}
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
                <div>
                  <dt className="text-[10px] tracking-[0.12em] text-white/50 uppercase">Carpet from</dt>
                  <dd className="mt-0.5 text-[14px] font-medium tabular-nums text-white">{formatArea(s.minArea)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] tracking-[0.12em] text-white/50 uppercase">Price from</dt>
                  <dd className="mt-0.5 text-[14px] font-medium tabular-nums text-white">{s.minPrice !== null ? formatINR(s.minPrice) : '—'}</dd>
                </div>
              </dl>

              <button
                onClick={() => onOpen(s.floorNumber)}
                className="group mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brass-400 text-[13px] font-semibold text-ink-950 shadow-[0_10px_28px_-12px_rgba(227,184,115,.75)] transition-colors hover:bg-brass-300"
              >
                Open floor {s.floorNumber}
                <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
              </button>
            </motion.div>
          ) : (
            <motion.div key="idle" {...swap}>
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
              <div className="mt-4 flex h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[12.5px] text-white/60">
                Hover a floor on the tower
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <p className="mt-3 text-center text-[10px] text-white/35">Sample availability and prices</p>
      </aside>

      {/* Desktop: time of day, bottom right */}
      <TimeToggle className="pointer-events-auto absolute right-8 bottom-7 z-20 hidden w-[300px] backdrop-blur-md md:flex lg:right-10" />

      {/* Phones */}
      <div className="glass pointer-events-auto absolute inset-x-2 bottom-2 z-30 rounded-[22px] p-3 md:hidden">
        <div className="flex items-baseline justify-between px-1.5 pb-3">
          <p className="text-[14px] font-medium text-white">{s ? `Floor ${s.floorNumber}` : 'Tap a floor on the tower'}</p>
          <p className="text-[12px] text-white/60">
            {s ? `${s.available} of ${s.total} available` : `${open.length} homes${from ? ` · from ${from}` : ''}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <TimeToggle className="flex-1" />
          {s && (
            <button
              onClick={() => onOpen(s.floorNumber)}
              className="h-11 shrink-0 rounded-full bg-brass-400 px-5 text-[13px] font-semibold text-ink-950"
            >
              Open →
            </button>
          )}
        </div>
      </div>
    </>
  );
}
