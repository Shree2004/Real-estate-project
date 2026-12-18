import { floorSummary, type Project, type Tower } from '@re/shared';
import { useViewer } from '../../store/viewer';

/** Vertical floor index on the right edge; hovering it highlights the floor in 3D. */
export function FloorRail({ project, tower, onOpen }: { project: Project; tower: Tower; onOpen: (n: number) => void }) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const floors = [...tower.floors].sort((a, b) => b.number - a.number);

  return (
    <nav
      aria-label="Floors"
      className="pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end md:flex lg:right-6"
      onMouseLeave={() => setHovered(null)}
    >
      {floors.map((f) => {
        const s = floorSummary(project, tower.id, f.number);
        const active = hovered === f.number;
        const soldOut = s.available === 0;
        return (
          <button
            key={f.number}
            onMouseEnter={() => setHovered(f.number)}
            onFocus={() => setHovered(f.number)}
            onClick={() => onOpen(f.number)}
            className="group flex items-center gap-2 pl-4"
            // Tall towers: the rail shrinks its steps to fit the screen.
            style={{ height: `min(22px, calc(74vh / ${floors.length}))` }}
            aria-label={`Floor ${f.number}, ${s.available} of ${s.total} available`}
          >
            <span
              className={`text-[10px] font-medium tracking-[0.12em] tabular-nums transition-all ${
                active ? 'translate-x-0 text-brass-300 opacity-100' : 'translate-x-1 text-mist-500 opacity-0 group-hover:opacity-100'
              }`}
            >
              {f.number}
            </span>
            <span
              className={`block h-px transition-all duration-300 ${
                active ? 'w-9 bg-brass-300' : soldOut ? 'w-3 bg-white/20' : 'w-5 bg-white/55 group-hover:w-7'
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
}
