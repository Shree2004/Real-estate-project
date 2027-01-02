import { useMemo, useRef, useState, type ReactNode } from 'react';
import { formatINR, type AdminHome } from '@re/shared';
import { useDesk } from './store';
import { StatusTag } from './ui';

const SIDE = 30;
const GAP = 3;
/** A window by its status, light enough for the number written in it. */
const PANE = { available: { fill: '#9fe0c3', line: '#4dbb8f' }, hold: { fill: '#fbd08c', line: '#e39a35' }, sold: { fill: '#e6dffd', line: '#bcaaf5' } };

interface Props {
  homes: AdminHome[];
  /** Height of a storey. */
  storey?: number;
  /** Width of a home; from 48 on, its number is written in its window. */
  bay?: number;
  /** Homes that the filters leave out: drawn, but faint. */
  dim?: (h: AdminHome) => boolean;
  chosen?: Set<string>;
  onHome: (h: AdminHome, e: React.MouseEvent) => void;
  onFloor?: (towerId: string, floor: number) => void;
  /** What a click does, said in the note beside the window. */
  hint?: string;
}

/**
 * Both towers from the front, standing on one ground line, a window to a home: green while it is
 * open, amber on hold, violet once sold. (The same homes are in the table, for reading and for the
 * keyboard.)
 */
export function Facade({ homes, storey = 11, bay = 34, dim, chosen, onHome, onFloor, hint }: Props) {
  const { towers, types } = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<{ h: AdminHome; x: number; y: number } | null>(null);

  const drawn = useMemo(() => {
    const tallest = Math.max(1, ...homes.map((h) => h.floorNumber));
    let x = 0;
    return {
      ground: 22 + tallest * storey,
      towers: towers.map((t) => {
        const mine = homes.filter((h) => h.towerId === t.id);
        const slots = [...new Set(mine.map((h) => h.slotCode))].sort();
        const floors = Math.max(0, ...mine.map((h) => h.floorNumber));
        const w = slots.length * bay + GAP + 6;
        const at = { ...t, x: x + SIDE, w, floors, homes: mine.map((h) => ({ h, col: slots.indexOf(h.slotCode) })) };
        x += SIDE + w + (bay > 34 ? 56 : 26);
        return at;
      }),
    };
  }, [homes, towers, storey, bay]);
  const last = drawn.towers.at(-1);
  if (!last) return null;
  const width = last.x + last.w + 8;
  const height = drawn.ground + 30;

  return (
    <div ref={box} className="relative" onMouseLeave={() => setOver(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="mx-auto block h-auto max-w-full" role="img" aria-label={`The towers from the front, a window for each home: ${homes.filter((h) => h.status === 'available').length} of ${homes.length} open`}>
        {drawn.towers.map((t) => {
          const top = drawn.ground - t.floors * storey;
          return (
            <g key={t.id}>
              <rect x={t.x} y={top - 6} width={t.w} height={t.floors * storey + 6} rx={4} fill="#f7f8f9" stroke="#e0e4e9" />
              {t.homes.map(({ h, col }) => {
                const [x, y] = [t.x + 3 + GAP + col * bay, drawn.ground - h.floorNumber * storey + 1];
                const sold = h.status === 'sold';
                const on = chosen?.has(h.id);
                return (
                  <g
                    key={h.id}
                    className="cursor-pointer"
                    opacity={dim?.(h) ? 0.22 : 1}
                    onClick={(e) => onHome(h, e)}
                    onMouseEnter={() => {
                      const b = box.current!.getBoundingClientRect();
                      const s = box.current!.querySelector('svg')!.getBoundingClientRect();
                      const k = s.width / width;
                      setOver({ h, x: s.left - b.left + (x + bay / 2) * k, y: s.top - b.top + y * k });
                    }}
                  >
                    <rect x={x - GAP / 2} y={y - 1} width={bay} height={storey} fill="transparent" />
                    <rect x={x + 0.5} y={y + 0.5} width={bay - GAP - 1} height={storey - 3} rx={1.5} fill={PANE[h.status].fill} stroke={PANE[h.status].line} />
                    {bay >= 48 && (
                      <text x={x + (bay - GAP) / 2} y={y + storey / 2 + 2.5} textAnchor="middle" className={`pointer-events-none text-[11px] font-medium tabular-nums ${sold ? 'fill-(--s-mute)' : 'fill-(--s-ink)'}`}>
                        {h.id}
                      </text>
                    )}
                    {(on || over?.h.id === h.id) && <rect x={x - 1} y={y - 1} width={bay - GAP + 2} height={storey} rx={2.5} fill="none" stroke={on ? '#1f2125' : '#8b97a9'} strokeWidth={on ? 2.2 : 1.8} />}
                  </g>
                );
              })}
              {Array.from({ length: t.floors }, (_, i) => i + 1)
                .filter((n) => n === 1 || n % 5 === 0 || n === t.floors)
                .filter((n) => n !== t.floors || t.floors % 5 > 1 || t.floors % 5 === 0)
                .map((n) => (
                  <text
                    key={n}
                    x={t.x - 7}
                    y={drawn.ground - n * storey + storey / 2 + 3.5}
                    textAnchor="end"
                    className={`fill-(--s-mute) text-[11px] tabular-nums ${onFloor ? 'cursor-pointer hover:fill-(--s-ink)' : ''}`}
                    onClick={() => onFloor?.(t.id, n)}
                  >
                    {n}
                  </text>
                ))}
              <text x={t.x + t.w / 2} y={drawn.ground + 21} textAnchor="middle" className="fill-(--s-ink2) text-[13px]">
                {t.name}
              </text>
            </g>
          );
        })}
        <path d={`M0 ${drawn.ground + 0.5}H${width}`} stroke="#c4cad2" />
      </svg>
      {over && (
        <Note x={over.x} y={over.y} below={over.y < 130}>
          <p className="text-[14px] leading-5 font-medium tabular-nums">Home {over.h.id}</p>
          <p className="text-[13px] leading-5 text-(--s-ink2)">
            {types.find((t) => t.id === over.h.unitTypeId)?.name}, floor {over.h.floorNumber}
          </p>
          <p className="mt-1.5 flex items-center justify-between gap-4 text-[13px] tabular-nums">
            <StatusTag status={over.h.status} />
            {formatINR(over.h.price)}
          </p>
          {hint && <p className="mt-1.5 text-[12px] leading-4 text-(--s-mute)">{hint}</p>}
        </Note>
      )}
    </div>
  );
}

/** The note that follows the pointer over a chart. */
export const Note = ({ x, y, below, children }: { x: number | string; y: number; below?: boolean; children: ReactNode }) => (
  <div className="desk-pop pointer-events-none absolute z-20 w-max max-w-[220px] rounded-[10px] px-3 py-2" style={{ left: x, top: below ? y + 22 : y - 8, transform: `translate(-50%, ${below ? 0 : -100}%)` }}>
    {children}
  </div>
);
