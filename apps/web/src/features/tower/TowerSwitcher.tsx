import { AnimatePresence, motion } from 'motion/react';
import type { Tower } from '@re/shared';

const Arrow = ({ dir }: { dir: 1 | -1 }) => (
  <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {dir > 0 ? <path d="M6 3.5 10.5 8 6 12.5" /> : <path d="M10 3.5 5.5 8l4.5 4.5" />}
  </svg>
);

/** Orbit icon: a ring with an arrowhead, for "turn to the next tower". */
const OrbitIcon = () => (
  <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="10" cy="11" rx="7.5" ry="3" />
    <path d="M7 4.5v8.2M13 4.5v8.2M7 4.5h6" />
    <path d="m15.6 9.2 1.9 1.6-2.3.9" />
  </svg>
);

/** Switch between the project's towers; the scene orbits to the next one. */
export function TowerSwitcher({
  towers,
  index,
  busy,
  onTurn,
  className = '',
}: {
  towers: Tower[];
  index: number;
  busy: boolean;
  onTurn: (dir: 1 | -1) => void;
  className?: string;
}) {
  if (towers.length < 2) return null;
  const tower = towers[index];
  const btn =
    'grid size-10 shrink-0 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40';
  return (
    <div className={`glass-strong pointer-events-auto flex items-center gap-1 rounded-full p-1.5 ${className}`}>
      <button className={btn} onClick={() => onTurn(-1)} disabled={busy} aria-label="Previous tower">
        <Arrow dir={-1} />
      </button>

      <button
        onClick={() => onTurn(1)}
        disabled={busy}
        className="group flex min-w-[150px] items-center gap-3 rounded-full px-3 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
        aria-label="Turn to the next tower"
      >
        <span className="grid size-8 place-items-center rounded-full bg-brass-400/15 text-brass-300 transition-transform duration-500 group-hover:rotate-180">
          <OrbitIcon />
        </span>
        <span className="relative h-9 min-w-0 flex-1 overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={tower.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.35, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 flex flex-col justify-center"
            >
              <span className="text-[14px] leading-tight font-medium text-white">{tower.name}</span>
              <span className="text-[11px] leading-tight text-white/55">
                {tower.floors.length} floors · {index + 1} of {towers.length}
              </span>
            </motion.span>
          </AnimatePresence>
        </span>
      </button>

      <button className={btn} onClick={() => onTurn(1)} disabled={busy} aria-label="Next tower">
        <Arrow dir={1} />
      </button>
    </div>
  );
}
