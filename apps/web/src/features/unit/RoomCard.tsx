import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { bounds, contains, edgesOf, feetInches, roomArea, roomFeet, roomSize, type Item, type ItemKind, type LayoutRoom, type Pt, type UnitLayout } from '@re/shared';
import { IconButton, Sign } from '../../components/PageBar';
import { spacesOf } from './walk';

const EASE = [0.22, 1, 0.36, 1] as const;

/** What hangs on walls or from the ceiling isn't drawn on a plan. */
const HUNG = new Set<ItemKind>(['ac', 'art', 'mirror', 'mirrorTall', 'mirrorArch', 'mirrorOval', 'shelf', 'photos', 'panel', 'pendant', 'sconce', 'uppers', 'purifier', 'rack', 'garden', 'lantern', 'appliance']);
const ROUND = new Set<ItemKind>(['plant', 'plantTall', 'roundTable', 'stool', 'wc', 'washer']);

const DRAW = { w: 176, h: 132, left: 34, top: 20 };

/** The room you stand in as an architect draws it: walls, windows, doorways, furniture and its two sizes. */
function RoomPlan({ layout, room }: { layout: UnitLayout; room: LayoutRoom }) {
  const b = bounds(room.outline);
  const [wide, deep] = roomFeet(room);
  const k = Math.min((DRAW.w - DRAW.left - 3) / b.w, (DRAW.h - DRAW.top - 3) / b.h);
  const at = ([x, y]: Pt): Pt => [DRAW.left + (x - b.x) * k, DRAW.top + (y - b.y) * k];
  const line = (pts: Pt[]) => pts.map(at).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');
  const [x0, y0] = at([b.x, b.y]);
  const [x1, y1] = at([b.x + b.w, b.y + b.h]);

  // Openings on this room's own walls.
  const on = ([x, y]: Pt, [p, q]: [Pt, Pt]) =>
    (Math.abs(p[0] - q[0]) < 0.05 && Math.abs(x - p[0]) < 0.05 && y > Math.min(p[1], q[1]) - 0.05 && y < Math.max(p[1], q[1]) + 0.05) ||
    (Math.abs(p[1] - q[1]) < 0.05 && Math.abs(y - p[1]) < 0.05 && x > Math.min(p[0], q[0]) - 0.05 && x < Math.max(p[0], q[0]) + 0.05);
  const walls = edgesOf(room.outline);
  const openings = layout.openings.filter((o) => walls.some((w) => on(o.a, w) && on(o.b, w)));
  const things = (layout.furniture ?? []).filter((f) => !HUNG.has(f.kind) && contains(room.outline, [f.x + f.w / 2, f.y + f.d / 2])).sort((p, q) => Number(q.kind === 'rug') - Number(p.kind === 'rug'));

  return (
    <motion.svg key={room.name} viewBox={`0 0 ${DRAW.w} ${DRAW.h}`} className="block w-[176px] shrink-0" role="img" aria-label={`Plan of the room, ${roomSize(room)}`} initial="off" animate="on">
      <path d={`M${line(room.outline)}Z`} fill="rgb(240 207 150 / .1)" />
      <motion.g variants={{ off: { opacity: 0 }, on: { opacity: 1 } }} transition={{ duration: 0.5, delay: 0.45 }} fill="none" stroke="var(--s-ink2)" strokeWidth={0.9} strokeLinejoin="round">
        {things.map((f, i) => (
          <Thing key={i} item={f} at={at} k={k} />
        ))}
      </motion.g>
      {/* The walls stop at every opening. */}
      <mask id="room-walls" maskUnits="userSpaceOnUse" x="0" y="0" width={DRAW.w} height={DRAW.h}>
        <rect width={DRAW.w} height={DRAW.h} fill="#fff" />
        {openings.map((o, i) => (
          <path key={i} d={`M${line([o.a, o.b])}`} stroke="#000" strokeWidth={6} />
        ))}
      </mask>
      <motion.path mask="url(#room-walls)" d={`M${line(room.outline)}Z`} fill="none" stroke="var(--s-ink)" strokeWidth={2.6} strokeLinejoin="miter" variants={{ off: { pathLength: 0 }, on: { pathLength: 1 } }} transition={{ duration: 0.9, ease: EASE }} />
      <motion.g variants={{ off: { opacity: 0 }, on: { opacity: 1 } }} transition={{ duration: 0.3, delay: 0.7 }}>
        {openings.map((o, i) => {
          const d = `M${line([o.a, o.b])}`;
          if (o.kind === 'window' || o.kind === 'slider') return <path key={i} d={d} stroke="var(--s-accent)" strokeWidth={2} />;
          // No wall at all: the room runs on into the next one.
          return o.kind === 'open' ? <path key={i} d={d} stroke="var(--s-mute)" strokeWidth={0.8} strokeDasharray="3 3" /> : null;
        })}
      </motion.g>
      <motion.g variants={{ off: { opacity: 0 }, on: { opacity: 1 } }} transition={{ duration: 0.4, delay: 0.5 }} stroke="var(--s-mute)" strokeWidth={0.9} className="text-[11px] tabular-nums">
        <path d={`M${x0} 13H${x1}M${x0} 10.500v5M${x1} 10.500v5M25 ${y0}V${y1}M22.500 ${y0}h5M22.500 ${y1}h5`} fill="none" />
        <text x={(x0 + x1) / 2} y={8.5} textAnchor="middle" fill="var(--s-ink)" stroke="none">
          {feetInches(wide)}
        </text>
        <text transform={`translate(18 ${(y0 + y1) / 2}) rotate(-90)`} textAnchor="middle" fill="var(--s-ink)" stroke="none">
          {feetInches(deep)}
        </text>
      </motion.g>
    </motion.svg>
  );
}

function Thing({ item: f, at, k }: { item: Item; at: (p: Pt) => Pt; k: number }) {
  const [x, y] = at([f.x, f.y]);
  const [w, d] = [f.w * k, f.d * k];
  if (ROUND.has(f.kind)) return <ellipse cx={x + w / 2} cy={y + d / 2} rx={w / 2} ry={d / 2} />;
  if (f.kind === 'rug') return <rect x={x} y={y} width={w} height={d} strokeOpacity={0.35} strokeDasharray="2.500 2" />;
  if (f.kind === 'shower') return <path d={`M${x} ${y}h${w}v${d}h${-w}ZM${x} ${y}l${w} ${d}M${x + w} ${y}l${-w} ${d}`} strokeOpacity={0.5} />;
  const across = f.back === 'left' || f.back === 'right';
  // The headboard end of a bed, the back of a sofa: a second line inside that side.
  const inset = f.kind === 'bed' ? 0.24 : f.kind === 'sofa' ? 0.28 : 0;
  const far = f.back === 'right' || f.back === 'bottom';
  const t = inset && (across ? x + w * (far ? 1 - inset : inset) : y + d * (far ? 1 - inset : inset));
  return (
    <g>
      <rect x={x} y={y} width={w} height={d} rx={1.2} fill="rgb(255 255 255 / .07)" />
      {inset > 0 && <path d={across ? `M${t} ${y}v${d}` : `M${x} ${t}h${w}`} />}
    </g>
  );
}

/** Where you are in the walk: a fine line filling up, room by room. */
function Progress({ n, of }: { n: number; of: number }) {
  return (
    <div className="flex gap-1" aria-hidden>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/15">
          <motion.span className="block h-full origin-left bg-(--s-act)" initial={false} animate={{ scaleX: i < n ? 1 : 0 }} transition={{ duration: 0.4, delay: i === n - 1 ? 0.15 : 0, ease: EASE }} />
        </span>
      ))}
    </div>
  );
}

/**
 * The card at the top left of the walk: the room, drawn with its sizes, how far through the home
 * you are, and the rooms before and after it. On a phone only the name, size and line stay.
 */
export function RoomCard({ layout, room: index, home, back, onBack, onPick, phone, children }: { layout: UnitLayout; room: number; /** "Home 2803, Tower A, floor 28" */ home: string; back: string; onBack: () => void; onPick: (i: number) => void; phone: boolean; children?: ReactNode }) {
  const rooms = spacesOf(layout);
  const room = rooms[index];
  const n = rooms.length;
  const [before, after] = [(index + n - 1) % n, (index + 1) % n];

  if (phone)
    return (
      <div className="sheet sheet-still pointer-events-auto min-w-0 flex-1 overflow-hidden rounded-[16px]">
        <div className="flex items-center gap-2 p-2">
          <IconButton sign="back" label={back} onClick={onBack} />
          <div className="min-w-0 flex-1">
            <motion.h1 key={room.name} className="truncate font-display text-[22px] leading-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
              {room.name}
            </motion.h1>
            <p className="truncate text-[13px] leading-4 text-(--s-ink2) tabular-nums">
              {roomSize(room)}, room {index + 1} of {n}
            </p>
          </div>
          {children}
        </div>
        <div className="px-3 pb-2.5">
          <Progress n={index + 1} of={n} />
        </div>
      </div>
    );

  return (
    <div className="sheet sheet-still pointer-events-auto w-[336px] overflow-hidden rounded-[20px]">
      <div className="flex items-center gap-1 border-b border-(--s-line) p-1.5 pr-5">
        <IconButton sign="back" label={back} onClick={onBack} />
        <p className="min-w-0 truncate text-[14px] leading-5 text-(--s-ink2) tabular-nums">{home}</p>
      </div>
      <div className="px-5 pt-4 pb-5">
        <motion.h1 key={room.name} className="font-display text-[36px] leading-10" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: EASE }}>
          {room.name}
        </motion.h1>
        <div className="mt-3 flex items-center justify-between gap-4">
          <RoomPlan layout={layout} room={room} />
          <motion.div key={room.name} className="min-w-0 flex-1 text-right" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.3 }}>
            <p className="font-display text-[32px] leading-8 text-(--s-accent) tabular-nums">{Math.round(roomArea(room))}</p>
            <p className="mt-0.5 text-[13px] leading-4 text-(--s-ink2)">sq ft</p>
            <p className="mt-4 text-[15px] leading-5 font-medium tabular-nums">{feetInches(layout.walls.height)}</p>
            <p className="text-[13px] leading-4 text-(--s-ink2)">ceiling</p>
          </motion.div>
        </div>
        <p className="mt-4 mb-2 text-[13px] leading-4 text-(--s-ink2) tabular-nums">
          Room {index + 1} of {n}
        </p>
        <Progress n={index + 1} of={n} />
      </div>
      <div className="grid grid-cols-2 border-t border-(--s-line)">
        {([['left', before], ['right', after]] as const).map(([sign, i]) => (
          <button
            key={sign}
            type="button"
            onClick={() => onPick(i)}
            aria-label={`Walk to ${rooms[i].name}`}
            className={`group/next flex h-12 min-w-0 items-center gap-2 px-4 text-[14px] font-medium transition-colors duration-150 hover:bg-(--s-raise) hover:text-(--s-accent) ${sign === 'right' ? 'flex-row-reverse border-l border-(--s-line)' : ''}`}
          >
            <span className={`shrink-0 transition-transform duration-200 ${sign === 'left' ? 'group-hover/next:-translate-x-1' : 'group-hover/next:translate-x-1'}`}>
              <Sign name={sign} />
            </span>
            <span className="truncate">{rooms[i].name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
