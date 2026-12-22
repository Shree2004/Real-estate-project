import { memo, useEffect, useMemo, useRef } from 'react';
import { floorSummary, type Project, type Tower } from '@re/shared';
import { useViewer } from '../../store/viewer';

/** One floor's tick. Memoised: pointing at a floor redraws two ticks, not the whole rail. */
const Tick = memo(function Tick({
  floor,
  available,
  total,
  count,
  active,
  onHover,
  onOpen,
}: {
  floor: number;
  available: number;
  total: number;
  /** Floors in the rail. */
  count: number;
  active: boolean;
  onHover: (n: number) => void;
  onOpen: (n: number) => void;
}) {
  return (
    <button
      onMouseEnter={() => onHover(floor)}
      onFocus={() => onHover(floor)}
      onClick={() => onOpen(floor)}
      className="group flex items-center gap-2 pl-4"
      // Tall towers: the rail shrinks its steps to fit the screen.
      style={{ height: `min(22px, calc(74vh / ${count}))` }}
      aria-label={`Floor ${floor}, ${available} of ${total} available`}
    >
      <span
        className={`text-[10px] font-medium tracking-[0.12em] tabular-nums transition-all ${
          active ? 'translate-x-0 text-brass-300 opacity-100' : 'translate-x-1 text-mist-500 opacity-0 group-hover:opacity-100'
        }`}
      >
        {floor}
      </span>
      <span
        className={`block h-px transition-all duration-300 ${
          active ? 'w-9 bg-brass-300' : available === 0 ? 'w-3 bg-white/20' : 'w-5 bg-white/55 group-hover:w-7'
        }`}
      />
    </button>
  );
});

/** Vertical floor index on the right edge; hovering it highlights the floor in 3D. */
export function FloorRail({ project, tower, onOpen }: { project: Project; tower: Tower; onOpen: (n: number) => void }) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const floors = useMemo(
    () =>
      [...tower.floors]
        .sort((a, b) => b.number - a.number)
        .map((f) => {
          const s = floorSummary(project, tower.id, f.number);
          return { n: f.number, available: s.available, total: s.total };
        }),
    [project, tower],
  );
  // The page passes a new onOpen each time it draws; the ticks keep one that calls the latest.
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  }, [onOpen]);
  const open = useMemo(() => (n: number) => latest.current(n), []);

  return (
    <nav
      aria-label="Floors"
      className="pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end md:flex lg:right-6"
      onMouseLeave={() => setHovered(null)}
    >
      {floors.map((f) => (
        <Tick key={f.n} floor={f.n} available={f.available} total={f.total} count={floors.length} active={hovered === f.n} onHover={setHovered} onOpen={open} />
      ))}
    </nav>
  );
}
