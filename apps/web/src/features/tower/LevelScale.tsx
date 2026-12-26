import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { floorSummary, type Project, type Tower } from '@re/shared';
import { useViewer } from '../../store/viewer';

/** Where the tower's floors fall on the page (px), floor 1 first. */
export interface Levels {
  ys: number[];
  /** Which side of the building the scale stands, and where its line runs. */
  side: 'left' | 'right';
  at: number;
}

const Tick = memo(function Tick({ floor, y, step, open, total, named, flip, active, onHover, onOpen }: { floor: number; y: number; step: number; open: number; total: number; named: boolean; flip: boolean; active: boolean; onHover: (n: number) => void; onOpen: (n: number) => void }) {
  return (
    <button
      type="button"
      onMouseEnter={() => onHover(floor)}
      onFocus={() => onHover(floor)}
      onClick={() => onOpen(floor)}
      aria-label={`Floor ${floor}, ${open} of ${total} open`}
      className={`group absolute left-0 flex w-16 items-center gap-2 ${flip ? 'flex-row-reverse' : ''}`}
      style={{ top: y - step / 2, height: step }}
    >
      <span className={`h-px transition-colors duration-150 ${named ? 'w-6' : 'w-3.5'} ${active ? 'bg-white' : open ? 'bg-white/75 group-hover:bg-white' : 'bg-white/35'}`} />
      {named && <span className={`text-[12px] leading-none tabular-nums [text-shadow:0_0_6px_rgb(14_16_20/.8)] ${active ? 'text-[15px] font-semibold text-white' : 'text-white/85'}`}>{floor}</span>}
    </button>
  );
});

/**
 * The scale of levels an architect draws beside an elevation: each tick is level with its floor
 * in the picture. Point along it to run through the floors; a click opens one.
 */
export function LevelScale({ project, tower, levels, onOpen, onUse }: { project: Project; tower: Tower; levels: Levels; onOpen: (n: number) => void; /** The pointer is on the scale (or has left it). */ onUse: (on: boolean) => void }) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const [using, setUsing] = useState(false);
  const floors = useMemo(() => [...tower.floors].sort((a, b) => a.number - b.number).map((f) => floorSummary(project, tower.id, f.number)), [project, tower]);
  // The page passes a new onOpen each time it draws; the ticks keep one that calls the latest.
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  }, [onOpen]);
  const open = useMemo(() => (n: number) => latest.current(n), []);
  const use = (on: boolean) => {
    setUsing(on);
    onUse(on);
    if (!on) setHovered(null);
  };

  const step = levels.ys.length > 1 ? levels.ys[0] - levels.ys[1] : 0;
  const top = floors.length;
  const right = levels.side === 'right';
  // Every fifth floor is numbered, and the one in hand; numbers it would run into step aside.
  const named = (n: number) => n === hovered || ((n === 1 || n === top || (n % 5 === 0 && top - n > 1)) && (hovered === null || Math.abs(n - hovered) * step > 14));

  return (
    <nav
      aria-label="Floors"
      // On the right, the floating card needs the space while you point at the tower itself.
      className={`absolute inset-y-0 z-10 hidden transition-opacity duration-200 lg:block ${right && hovered !== null && !using ? 'opacity-0' : ''}`}
      style={{ left: right ? levels.at - 64 : levels.at }}
    >
      <div className="pointer-events-auto absolute top-0 left-0 w-16 [filter:drop-shadow(0_0_3px_rgb(14_16_20/.55))]" onMouseEnter={() => use(true)} onMouseLeave={() => use(false)}>
        {floors.map((f, i) =>
          levels.ys[i] === undefined ? null : (
            <Tick key={f.floorNumber} floor={f.floorNumber} y={levels.ys[i]} step={step} open={f.available} total={f.total} named={named(f.floorNumber)} flip={right} active={hovered === f.floorNumber} onHover={setHovered} onOpen={open} />
          ),
        )}
      </div>
    </nav>
  );
}
