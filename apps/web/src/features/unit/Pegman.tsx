import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Person } from './icons';

/**
 * The figure you pick up and drop into a room to stand in it, as in a
 * street-level map. While carried it hangs from the pointer and the room
 * beneath it lights up; let go over a room to step inside. A tap steps into
 * the picked room, or the living room.
 */
export function Pegman({
  pickAt,
  onCarry,
  onOver,
  onDrop,
  onTap,
  compact = false,
}: {
  /** Room (index into rooms) under a point on screen. */
  pickAt: (x: number, y: number) => number | null;
  /** Carrying starts or ends. */
  onCarry: (on: boolean) => void;
  onOver: (i: number | null) => void;
  onDrop: (i: number) => void;
  onTap: () => void;
  compact?: boolean;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [tilt, setTilt] = useState(0);
  const lastX = useRef(0);

  const end = () => {
    start.current = null;
    setAt(null);
    setOver(null);
    onOver(null);
    onCarry(false);
  };

  return (
    <>
      <button
        aria-label="Walk through: drag the figure into a room, or tap to step in"
        title="Drag into a room to step inside"
        className={`group glass-strong flex touch-none items-center gap-2.5 rounded-full p-1.5 select-none ${compact ? '' : 'pr-4'}`}
        onPointerDown={(e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* pointer already gone */
          }
          start.current = { x: e.clientX, y: e.clientY };
          lastX.current = e.clientX;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          if (!at && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
          if (!at) onCarry(true);
          setAt({ x: e.clientX, y: e.clientY });
          // Swings a little with the way it is carried.
          setTilt((t) => t * 0.6 + Math.max(-18, Math.min(18, (e.clientX - lastX.current) * 1.6)) * 0.4);
          lastX.current = e.clientX;
          const i = pickAt(e.clientX, e.clientY);
          setOver(i);
          onOver(i);
        }}
        onPointerUp={(e) => {
          if (!start.current) return;
          if (at) {
            const i = pickAt(e.clientX, e.clientY);
            end();
            if (i !== null) onDrop(i);
          } else {
            start.current = null;
            onTap();
          }
        }}
        onPointerCancel={end}
        onClick={(e) => {
          // Enter or Space (a click with no pointer behind it).
          if (e.detail === 0) onTap();
        }}
      >
        <span
          className={`grid place-items-center rounded-full bg-brass-300 text-ink-950 shadow-[0_6px_16px_-4px_rgba(0,0,0,.6)] ring-2 ring-white/80 transition-transform duration-200 group-hover:-translate-y-0.5 ${compact ? 'size-9' : 'size-10'}`}
          style={{ opacity: at ? 0.35 : 1 }}
        >
          <Person size={compact ? 17 : 19} />
        </span>
        {!compact && (
          <span className="text-left leading-tight">
            <span className="block text-[12.5px] font-semibold text-white">Walk through</span>
            <span className="block text-[10.5px] text-white/55">Drag me into a room</span>
          </span>
        )}
      </button>
      {at &&
        createPortal(
          <div className="pointer-events-none fixed top-0 left-0 z-[100]" style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
            {/* Where it will land. */}
            <span
              className="absolute top-[30px] left-0 h-2.5 w-7 -translate-x-1/2 rounded-[50%] transition-colors"
              style={{ background: over !== null ? 'rgba(240,207,150,.55)' : 'rgba(0,0,0,.45)', filter: 'blur(1.5px)' }}
            />
            <span
              className="absolute -top-[30px] left-0 grid size-11 -translate-x-1/2 place-items-center rounded-full bg-brass-300 text-ink-950 shadow-[0_14px_24px_-8px_rgba(0,0,0,.7)] ring-2 ring-white/90"
              style={{ transform: `rotate(${tilt}deg)`, transformOrigin: '50% 0%', transition: 'transform .08s linear' }}
            >
              <Person size={22} />
            </span>
            {/* Over a room the room's own label says where you'll land. */}
            {over === null && (
              <span className="glass-strong absolute top-[46px] left-0 -translate-x-1/2 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-white">
                Drop in a room
              </span>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
