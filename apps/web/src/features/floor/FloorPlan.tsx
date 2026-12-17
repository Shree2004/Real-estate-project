import { memo } from 'react';
import type { UnitStatus } from '@re/shared';
import type { FloorDrawing, PlanRoom, PlanUnit, Rect, Side } from './plans';

export interface PlanHome {
  id: string;
  code: string;
  status: UnitStatus;
  carpetArea: number;
}

const INK = '#262a33';
const WALL = '#3b404c';
const LABEL = '#5f6574';
const DIM = '#9aa0ad';
const PAPER = '#f7f5f0';
const BRASS = '#b8863c';

/** Status tints on paper: quiet at rest, stronger when the home is picked. */
const TINT: Record<UnitStatus, { fill: string; strong: string; badge: string }> = {
  available: { fill: 'rgba(47,158,120,.13)', strong: 'rgba(47,158,120,.26)', badge: '#2f9e78' },
  hold: { fill: 'rgba(222,145,52,.15)', strong: 'rgba(222,145,52,.3)', badge: '#d98b2b' },
  sold: { fill: 'rgba(110,116,132,.10)', strong: 'rgba(110,116,132,.2)', badge: '#8a909e' },
};

/** Plan units to feet for this home, from its carpet area. */
function feetPerUnit(u: PlanUnit, carpetArea: number) {
  const a = u.rooms.reduce((s, r) => s + r.w * r.h, 0);
  return Math.sqrt(carpetArea / a);
}
const ft = (v: number) => {
  const inches = Math.round(v * 12);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
};

/** Windows on the stretches of outside wall a room has. */
function windows(room: PlanRoom, u: PlanUnit) {
  const r = u.rect;
  const out: Rect[] = [];
  const along = (len: number) => Math.min(len * 0.5, 96);
  const T = 9;
  const on = (side: Side) => u.facades.includes(side);
  if (on('top') && Math.abs(room.y - r.y) < 0.5) {
    const l = along(room.w);
    out.push({ x: room.x + (room.w - l) / 2, y: room.y - T / 2, w: l, h: T });
  }
  if (on('bottom') && Math.abs(room.y + room.h - (r.y + r.h)) < 0.5) {
    const l = along(room.w);
    out.push({ x: room.x + (room.w - l) / 2, y: room.y + room.h - T / 2, w: l, h: T });
  }
  if (on('left') && Math.abs(room.x - r.x) < 0.5) {
    const l = along(room.h);
    out.push({ x: room.x - T / 2, y: room.y + (room.h - l) / 2, w: T, h: l });
  }
  if (on('right') && Math.abs(room.x + room.w - (r.x + r.w)) < 0.5) {
    const l = along(room.h);
    out.push({ x: room.x + room.w - T / 2, y: room.y + (room.h - l) / 2, w: T, h: l });
  }
  return out;
}

function Room({ room, scale, compact }: { room: PlanRoom; scale: number; compact: boolean }) {
  const outdoor = room.kind === 'outdoor';
  const cx = room.x + room.w / 2;
  const cy = room.y + room.h / 2;
  const name = room.name.toUpperCase();
  // Only label rooms the words fit in.
  const fits = room.w > name.length * 7.2 + 10 && room.h > 34;
  const vertical = !fits && room.h > name.length * 7.2 + 10 && room.w > 26;
  const showDims = !compact && !outdoor && fits && room.h > 52 && room.kind !== 'foyer';
  return (
    <g>
      <rect
        x={room.x}
        y={room.y}
        width={room.w}
        height={room.h}
        fill={outdoor ? 'rgba(160,170,150,.12)' : room.kind === 'wet' ? 'rgba(120,140,160,.10)' : 'none'}
        stroke={WALL}
        strokeWidth={outdoor ? 1 : 1.6}
        strokeDasharray={outdoor ? '5 4' : undefined}
      />
      {!compact && room.kind !== 'foyer' && (fits || vertical) && (
        <text
          x={cx}
          y={showDims ? cy - 3 : cy + 3.5}
          transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
          textAnchor="middle"
          fontSize={10.5}
          letterSpacing={1.1}
          fontWeight={600}
          fill={outdoor ? DIM : LABEL}
        >
          {name}
        </text>
      )}
      {showDims && (
        <text x={cx} y={cy + 13} textAnchor="middle" fontSize={10} fill={DIM} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {ft(room.w * scale)} × {ft(room.h * scale)}
        </text>
      )}
    </g>
  );
}

/** A home: tint, rooms, walls, windows, front door, code badge. */
const Home = memo(function Home({
  u,
  home,
  active,
  compact,
}: {
  u: PlanUnit;
  home: PlanHome | undefined;
  active: boolean;
  compact: boolean;
}) {
  const status = home?.status ?? 'sold';
  const tint = TINT[status];
  const scale = home ? feetPerUnit(u, home.carpetArea) : 0.12;
  const r = u.rect;
  const d = u.door;
  const doorW = 30;
  return (
    <g data-unit={u.code}>
      {/* Status tint, under the walls. */}
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={active ? tint.strong : tint.fill} style={{ transition: 'fill .25s ease' }} />
      {status === 'sold' && <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="url(#plan-hatch)" />}
      {u.outdoor.map((room, i) => (
        <Room key={`o${i}`} room={room} scale={scale} compact={compact} />
      ))}
      {u.rooms.map((room, i) => (
        <Room key={i} room={room} scale={scale} compact={compact} />
      ))}
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={INK} strokeWidth={4} />
      {u.rooms.flatMap((room, i) =>
        windows(room, u).map((w, j) => (
          <g key={`${i}-${j}`}>
            <rect x={w.x} y={w.y} width={w.w} height={w.h} fill={PAPER} stroke={WALL} strokeWidth={1} />
            {w.w > w.h ? (
              <line x1={w.x} x2={w.x + w.w} y1={w.y + w.h / 2} y2={w.y + w.h / 2} stroke={WALL} strokeWidth={0.8} />
            ) : (
              <line y1={w.y} y2={w.y + w.h} x1={w.x + w.w / 2} x2={w.x + w.w / 2} stroke={WALL} strokeWidth={0.8} />
            )}
          </g>
        )),
      )}
      {/* Front door: a gap in the wall with its swing. */}
      <rect x={d.x - 3} y={d.y - doorW / 2} width={6} height={doorW} fill={PAPER} />
      <path
        d={
          d.side === 'right'
            ? `M ${d.x} ${d.y - doorW / 2} L ${d.x - doorW} ${d.y - doorW / 2} A ${doorW} ${doorW} 0 0 0 ${d.x} ${d.y + doorW / 2}`
            : `M ${d.x} ${d.y - doorW / 2} L ${d.x + doorW} ${d.y - doorW / 2} A ${doorW} ${doorW} 0 0 1 ${d.x} ${d.y + doorW / 2}`
        }
        fill="none"
        stroke={WALL}
        strokeWidth={1}
      />
      {/* Highlight ring. */}
      <rect
        x={r.x - 3}
        y={r.y - 3}
        width={r.w + 6}
        height={r.h + 6}
        rx={4}
        fill="none"
        stroke={BRASS}
        strokeWidth={3.5}
        style={{ opacity: active ? 1 : 0, transition: 'opacity .25s ease' }}
      />
      {/* Code badge in the foyer. */}
      <g transform={`translate(${u.badge.x} ${u.badge.y})`}>
        <circle r={compact ? 30 : active ? 23 : 20} fill={tint.badge} stroke={PAPER} strokeWidth={3} style={{ transition: 'r .25s ease' }} />
        <text
          y={compact ? 9 : 5.5}
          textAnchor="middle"
          fontSize={compact ? (u.code.length > 1 ? 22 : 26) : u.code.length > 1 ? 14 : 16}
          fontWeight={700}
          fill="#fff"
        >
          {u.code}
        </text>
      </g>
    </g>
  );
});

function Core({ drawing, compact }: { drawing: FloorDrawing; compact: boolean }) {
  const { lifts: L, lobby, services: S } = drawing;
  const lift = (x: number, y: number) => (
    <g key={x}>
      <rect x={x} y={y} width={44} height={44} fill="#ebe8e1" stroke={WALL} strokeWidth={1.4} />
      <path d={`M ${x} ${y} L ${x + 44} ${y + 44} M ${x + 44} ${y} L ${x} ${y + 44}`} stroke={DIM} strokeWidth={0.8} />
    </g>
  );
  const stair = (r: Rect) => (
    <g>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={WALL} strokeWidth={1.2} />
      {Array.from({ length: Math.floor(r.h / 11) }, (_, i) => (
        <line key={i} x1={r.x} x2={r.x + r.w / 2 - 3} y1={r.y + (i + 1) * 11} y2={r.y + (i + 1) * 11} stroke={DIM} strokeWidth={0.8} />
      ))}
      {Array.from({ length: Math.floor(r.h / 11) }, (_, i) => (
        <line key={`b${i}`} x1={r.x + r.w / 2 + 3} x2={r.x + r.w} y1={r.y + (i + 1) * 11} y2={r.y + (i + 1) * 11} stroke={DIM} strokeWidth={0.8} />
      ))}
      <line x1={r.x + r.w / 2} x2={r.x + r.w / 2} y1={r.y} y2={r.y + r.h} stroke={WALL} strokeWidth={1.2} />
    </g>
  );
  const small = (x: number, y: number, t: string) =>
    !compact && (
      <text x={x} y={y} textAnchor="middle" fontSize={9.5} letterSpacing={1} fontWeight={600} fill={DIM}>
        {t}
      </text>
    );
  return (
    <g>
      <rect x={L.x} y={L.y} width={L.w} height={L.h + lobby.h + S.h} fill="#efece6" />
      {lift(L.x + 12, L.y + 14)}
      {lift(L.x + L.w - 56, L.y + 14)}
      {small(L.x + L.w / 2, L.y + 74, 'LIFTS')}
      {stair({ x: L.x + 12, y: L.y + 86, w: L.w - 24, h: L.h - 98 })}
      <rect x={lobby.x} y={lobby.y} width={lobby.w} height={lobby.h} fill="#f3f0ea" stroke={WALL} strokeWidth={1.2} />
      {small(lobby.x + lobby.w / 2, lobby.y + lobby.h / 2 + 3, 'LIFT LOBBY')}
      {stair({ x: S.x + 12, y: S.y + 12, w: S.w - 24, h: 100 })}
      <rect x={S.x + 12} y={S.y + 124} width={S.w - 24} height={S.h - 136} fill="url(#plan-hatch)" stroke={WALL} strokeWidth={1} />
      {small(S.x + S.w / 2, S.y + 124 + (S.h - 136) / 2 + 3, 'SHAFTS')}
      <rect x={L.x} y={L.y} width={L.w} height={L.h + lobby.h + S.h} fill="none" stroke={INK} strokeWidth={4} />
    </g>
  );
}

/** The floor plate drawn as an architect's plan, with homes tinted by status. */
export function FloorPlan({
  drawing,
  homes,
  active,
  compact,
  title,
  onHover,
  onPick,
}: {
  drawing: FloorDrawing;
  /** Homes on this floor by slot code. */
  homes: Record<string, PlanHome>;
  /** Slot code of the home picked in the list or on the plan. */
  active: string | null;
  compact: boolean;
  title: string;
  onHover: (code: string | null) => void;
  onPick: (code: string) => void;
}) {
  const { width: W, height: H, plate: P, edges } = drawing;
  const edge = (side: Side) => {
    const t = edges[side].toUpperCase();
    const common = { fontSize: compact ? 22 : 11, letterSpacing: compact ? 3 : 3.2, fontWeight: 600, fill: DIM, textAnchor: 'middle' as const };
    if (side === 'top') return <text {...common} x={W / 2} y={P.y - (compact ? 52 : 50)}>{t}</text>;
    if (side === 'bottom') return <text {...common} x={W / 2} y={P.y + P.h + (compact ? 70 : 58)}>{t}</text>;
    const x = side === 'left' ? P.x - (compact ? 62 : 56) : P.x + P.w + (compact ? 62 : 56);
    return (
      <text {...common} x={x} y={H / 2} transform={`rotate(${side === 'left' ? -90 : 90} ${x} ${H / 2})`}>
        {t}
      </text>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block size-full select-none" role="img" aria-label={title}>
      <defs>
        <pattern id="plan-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="9" stroke="rgba(80,86,100,.22)" strokeWidth="1.4" />
        </pattern>
      </defs>
      {(['top', 'right', 'bottom', 'left'] as Side[]).map((s) => (
        <g key={s}>{edge(s)}</g>
      ))}
      {/* North arrow. */}
      {!compact && (
        <g transform={`translate(${W - 46} 46)`}>
          <circle r={19} fill="none" stroke={DIM} strokeWidth={1} />
          <path d="M 0 -15 L 6 6 L 0 2 L -6 6 Z" fill={INK} />
          <text y={-24} textAnchor="middle" fontSize={10} fontWeight={700} fill={LABEL}>
            N
          </text>
        </g>
      )}
      {/* The slab's outer edge, under the homes so their windows show through it. */}
      <rect x={P.x} y={P.y} width={P.w} height={P.h} fill="none" stroke={INK} strokeWidth={8} pointerEvents="none" />
      <Core drawing={drawing} compact={compact} />
      {drawing.units.map((u) => (
        <g
          key={u.code}
          className="cursor-pointer"
          onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(u.code)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(null)}
          onClick={() => onPick(u.code)}
        >
          <Home u={u} home={homes[u.code]} active={active === u.code} compact={compact} />
        </g>
      ))}
      {!compact && (
        <text x={P.x + P.w} y={H - 16} textAnchor="end" fontSize={9.5} letterSpacing={2} fontWeight={600} fill={DIM}>
          {title.toUpperCase()}
        </text>
      )}
    </svg>
  );
}
