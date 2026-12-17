import { memo } from 'react';
import type { UnitStatus } from '@re/shared';
import { furnish, MAT } from './furniture';
import { pathOf, type FloorDrawing, type PlanOpening, type PlanRoom, type PlanUnit, type Rect, type Side } from './plans';

/**
 * The floor as a rendered model seen from above: timber and stone floors,
 * raised walls that cast shadows, glass in the windows, furniture in every
 * room. Drawn once per floor (it never changes on hover); the hover layer
 * sits on top of it.
 */

const WALL = '#f3eee6';
const GLASS = '#9fbccb';
const LABEL = '#6a6157';
const SLAB = '#d4cabb';

const T_ROOM = 4.5;
const T_UNIT = 7;
const T_OUTER = 11;

function Defs() {
  return (
    <defs>
      <pattern id="fp-wood" width="72" height="18" patternUnits="userSpaceOnUse">
        <rect width="72" height="18" fill="#c7a782" />
        <rect y="9" width="72" height="9" fill="#c3a27c" />
        <line x1="0" x2="72" y1="9" y2="9" stroke="rgba(90,60,30,.16)" strokeWidth="0.7" />
        <line x1="0" x2="72" y1="18" y2="18" stroke="rgba(90,60,30,.16)" strokeWidth="0.7" />
        <line x1="26" x2="26" y1="0" y2="9" stroke="rgba(90,60,30,.14)" strokeWidth="0.7" />
        <line x1="58" x2="58" y1="9" y2="18" stroke="rgba(90,60,30,.14)" strokeWidth="0.7" />
      </pattern>
      <pattern id="fp-stone" width="30" height="30" patternUnits="userSpaceOnUse">
        <rect width="30" height="30" fill="#e2dacd" />
        <path d="M30 0H0V30" fill="none" stroke="rgba(80,65,45,.10)" strokeWidth="0.8" />
      </pattern>
      <pattern id="fp-tile" width="14" height="14" patternUnits="userSpaceOnUse">
        <rect width="14" height="14" fill="#d9dcd8" />
        <path d="M14 0H0V14" fill="none" stroke="rgba(60,70,75,.12)" strokeWidth="0.7" />
      </pattern>
      <pattern id="fp-deck" width="40" height="8" patternUnits="userSpaceOnUse">
        <rect width="40" height="8" fill="#9f8263" />
        <line x1="0" x2="40" y1="8" y2="8" stroke="rgba(40,25,10,.28)" strokeWidth="1" />
      </pattern>
      <pattern id="fp-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="#bfb5a5" />
        <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(60,50,40,.25)" strokeWidth="1.4" />
      </pattern>
      {/* Raised look: a darker side face below each shape, then a soft shadow cast down-right. */}
      <filter id="fp-raise-wall" x="-5%" y="-5%" width="110%" height="115%">
        <feOffset in="SourceAlpha" dx="0" dy="3.2" result="o" />
        <feFlood floodColor="#b3a792" />
        <feComposite in2="o" operator="in" result="side" />
        <feGaussianBlur in="SourceAlpha" stdDeviation="3.2" result="b" />
        <feOffset in="b" dx="3" dy="6" result="bo" />
        <feFlood floodColor="#24190e" floodOpacity="0.42" />
        <feComposite in2="bo" operator="in" result="shadow" />
        <feMerge>
          <feMergeNode in="shadow" />
          <feMergeNode in="side" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="fp-raise-item" x="-10%" y="-10%" width="120%" height="130%">
        <feOffset in="SourceAlpha" dx="0" dy="1.6" result="o" />
        <feFlood floodColor="#000" floodOpacity="0.16" />
        <feComposite in2="o" operator="in" result="side" />
        <feGaussianBlur in="SourceAlpha" stdDeviation="1.8" result="b" />
        <feOffset in="b" dx="1.6" dy="3.2" result="bo" />
        <feFlood floodColor="#24190e" floodOpacity="0.32" />
        <feComposite in2="bo" operator="in" result="shadow" />
        <feMerge>
          <feMergeNode in="shadow" />
          <feMergeNode in="side" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="fp-slab-shadow" x="-20%" y="-20%" width="140%" height="150%">
        <feGaussianBlur stdDeviation="18" />
      </filter>
      <radialGradient id="fp-light" cx="22%" cy="12%" r="95%">
        <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
        <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.28" />
      </radialGradient>
    </defs>
  );
}

const floorFill = (room: PlanRoom) =>
  room.kind === 'outdoor' ? 'url(#fp-deck)' : room.kind === 'wet' ? 'url(#fp-tile)' : room.kind === 'foyer' ? 'url(#fp-stone)' : 'url(#fp-wood)';

/** A stretch of wall an opening takes, as a box `t` thick. */
function span(o: PlanOpening, t: number): Rect {
  const [ax, ay] = o.a;
  const [bx, by] = o.b;
  return Math.abs(ay - by) < 0.5
    ? { x: Math.min(ax, bx), y: ay - t / 2, w: Math.abs(bx - ax), h: t }
    : { x: ax - t / 2, y: Math.min(ay, by), w: t, h: Math.abs(by - ay) };
}

/** Glass in the windows and balcony doors. */
const glassOf = (u: PlanUnit) => u.openings.filter((o) => o.kind === 'window' || o.kind === 'slider').map((o) => span(o, T_OUTER + 1));

function Glass({ r }: { r: Rect }) {
  const h = r.w > r.h;
  return (
    <g>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={GLASS} />
      {h ? (
        <line x1={r.x} x2={r.x + r.w} y1={r.y + r.h / 2} y2={r.y + r.h / 2} stroke="#e8f1f5" strokeWidth={1.2} />
      ) : (
        <line y1={r.y} y2={r.y + r.h} x1={r.x + r.w / 2} x2={r.x + r.w / 2} stroke="#e8f1f5" strokeWidth={1.2} />
      )}
    </g>
  );
}

/** The front door: a gap in the wall, a timber leaf and its swing. */
function Entry({ o, u }: { o: PlanOpening; u: PlanUnit }) {
  const w = Math.abs(o.b[1] - o.a[1]);
  const x = o.a[0];
  const y = (o.a[1] + o.b[1]) / 2;
  // Opens into the home, hinged on the upper jamb.
  const inward = x > u.rect.x + u.rect.w / 2 ? -1 : 1;
  return (
    <g>
      <rect x={x - T_UNIT / 2 - 1} y={y - w / 2} width={T_UNIT + 2} height={w} fill="url(#fp-stone)" />
      <line x1={x} y1={y - w / 2} x2={x + inward * w} y2={y - w / 2} stroke={MAT.wood} strokeWidth={2.2} />
      <path
        d={`M ${x + inward * w} ${y - w / 2} A ${w} ${w} 0 0 ${inward < 0 ? 0 : 1} ${x} ${y + w / 2}`}
        fill="none"
        stroke="rgba(90,70,50,.35)"
        strokeWidth={0.8}
        strokeDasharray="3 3"
      />
    </g>
  );
}

/** Doorways between rooms: the wall stops, a threshold shows. */
function Doorways({ u }: { u: PlanUnit }) {
  return (
    <g>
      {u.openings
        .filter((o) => o.kind === 'door' || o.kind === 'open')
        .map((o, i) => {
          const r = span(o, T_ROOM + 2.5);
          return <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={o.kind === 'open' ? 'url(#fp-wood)' : '#ddd3c4'} />;
        })}
    </g>
  );
}

function Core({ drawing }: { drawing: FloorDrawing }) {
  const { lifts: L, lobby, services: S } = drawing;
  const lift = (x: number, y: number) => (
    <g key={x}>
      <rect x={x} y={y} width={44} height={44} fill="#cfc6b7" />
      <rect x={x + 4} y={y + 4} width={36} height={36} fill="#bdb3a3" />
      <rect x={x + 8} y={y + 44 - 3} width={28} height={3} fill={MAT.metal} />
    </g>
  );
  const stair = (r: Rect, key: string) => {
    const n = Math.floor(r.h / 10);
    return (
      <g key={key}>
        <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#d8cfc1" />
        {Array.from({ length: n }, (_, i) => (
          <g key={i}>
            <rect x={r.x} y={r.y + i * 10} width={r.w / 2 - 2} height={10} fill={`rgba(255,255,255,${0.05 + (i / n) * 0.3})`} />
            <rect x={r.x + r.w / 2 + 2} y={r.y + i * 10} width={r.w / 2 - 2} height={10} fill={`rgba(255,255,255,${0.35 - (i / n) * 0.3})`} />
            <line x1={r.x} x2={r.x + r.w} y1={r.y + i * 10} y2={r.y + i * 10} stroke="rgba(70,55,40,.18)" strokeWidth={0.7} />
          </g>
        ))}
        <rect x={r.x + r.w / 2 - 2} y={r.y} width={4} height={r.h} fill={WALL} />
      </g>
    );
  };
  return (
    <g>
      <rect x={L.x} y={L.y} width={L.w} height={L.h} fill="#cbc2b3" />
      {lift(L.x + 12, L.y + 14)}
      {lift(L.x + L.w - 56, L.y + 14)}
      {stair({ x: L.x + 12, y: L.y + 76, w: L.w - 24, h: L.h - 88 }, 's1')}
      <rect x={lobby.x} y={lobby.y} width={lobby.w} height={lobby.h} fill="url(#fp-stone)" />
      <rect x={S.x} y={S.y} width={S.w} height={S.h} fill="#cbc2b3" />
      {stair({ x: S.x + 12, y: S.y + 12, w: S.w - 24, h: 100 }, 's2')}
      <rect x={S.x + 12} y={S.y + 124} width={S.w - 24} height={S.h - 136} fill="url(#fp-hatch)" />
    </g>
  );
}

function CoreItems({ drawing }: { drawing: FloorDrawing }) {
  const { lobby: B } = drawing;
  return (
    <g>
      <rect x={B.x + B.w / 2 - 9} y={B.y + B.h / 2 - 26} width={18} height={52} rx={3} fill={MAT.fabricDark} />
      <circle cx={B.x + 14} cy={B.y + 14} r={5} fill={MAT.pot} />
      <circle cx={B.x + 12} cy={B.y + 12} r={4.5} fill={MAT.leaf} />
      <circle cx={B.x + B.w - 14} cy={B.y + B.h - 14} r={5} fill={MAT.pot} />
      <circle cx={B.x + B.w - 12} cy={B.y + B.h - 16} r={4.5} fill={MAT.leafLight} />
    </g>
  );
}

/** The still drawing: floors, walls, glass, furniture, light. */
export const PlanArt = memo(function PlanArt({ drawing, compact }: { drawing: FloorDrawing; compact: boolean }) {
  const { width: W, height: H, plate: P, edges, units } = drawing;
  const rooms = units.flatMap((u) => [...u.outdoor, ...u.rooms].map((room) => ({ room, u, f: furnish(room, u) })));
  const coreRect: Rect = { x: drawing.lifts.x, y: drawing.lifts.y, w: drawing.lifts.w, h: drawing.lifts.h + drawing.lobby.h + drawing.services.h };
  const edge = (side: Side) => {
    const t = edges[side].toUpperCase();
    const c = { fontSize: compact ? 20 : 11, letterSpacing: 3.4, fontWeight: 600, fill: 'rgba(226,232,244,.42)', textAnchor: 'middle' as const };
    if (side === 'top') return <text {...c} x={W / 2} y={P.y - 52}>{t}</text>;
    if (side === 'bottom') return <text {...c} x={W / 2} y={P.y + P.h + 66}>{t}</text>;
    const x = side === 'left' ? P.x - 60 : P.x + P.w + 60;
    return (
      <text {...c} x={x} y={H / 2} transform={`rotate(${side === 'left' ? -90 : 90} ${x} ${H / 2})`}>
        {t}
      </text>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block size-full" aria-hidden>
      <Defs />
      {(['top', 'right', 'bottom', 'left'] as Side[]).map((s) => (
        <g key={s}>{edge(s)}</g>
      ))}
      {!compact && (
        <g transform={`translate(${W - 46} 46)`} opacity={0.6}>
          <circle r={18} fill="none" stroke="#e2e8f4" strokeWidth={1} />
          <path d="M 0 -14 L 5.5 5 L 0 1.5 L -5.5 5 Z" fill="#e2e8f4" />
          <text y={-23} textAnchor="middle" fontSize={10} fontWeight={700} fill="#e2e8f4">
            N
          </text>
        </g>
      )}

      {/* The slab sits on the ground with a soft shadow. */}
      <rect x={P.x + 10} y={P.y + 24} width={P.w} height={P.h} fill="#000" opacity={0.55} filter="url(#fp-slab-shadow)" />
      <rect x={P.x - 6} y={P.y - 6} width={P.w + 12} height={P.h + 12} fill={SLAB} />

      {/* Floors. */}
      {units.map((u) => (
        <rect key={u.code} x={u.rect.x} y={u.rect.y} width={u.rect.w} height={u.rect.h} fill="url(#fp-wood)" />
      ))}
      {rooms.map(({ room }, i) => (
        <path key={i} d={pathOf(room.poly)} fill={floorFill(room)} />
      ))}
      <Core drawing={drawing} />
      {/* Rugs. */}
      {rooms.map(({ f }, i) => f.flat && <g key={i} transform={f.transform}>{f.flat}</g>)}

      {/* Walls, raised, with glass. */}
      <g filter="url(#fp-raise-wall)">
        {rooms
          .filter(({ room }) => room.kind !== 'outdoor')
          .map(({ room }, i) => (
            <path key={i} d={pathOf(room.poly)} fill="none" stroke={WALL} strokeWidth={T_ROOM} strokeLinejoin="miter" />
          ))}
        {/* Balcony railings. */}
        {rooms
          .filter(({ room }) => room.kind === 'outdoor')
          .map(({ room }, i) => (
            <rect key={`o${i}`} x={room.x} y={room.y} width={room.w} height={room.h} fill="none" stroke="#e9e3d8" strokeWidth={2.4} />
          ))}
        {units.map((u) => (
          <rect key={u.code} x={u.rect.x} y={u.rect.y} width={u.rect.w} height={u.rect.h} fill="none" stroke={WALL} strokeWidth={T_UNIT} />
        ))}
        <rect x={coreRect.x} y={coreRect.y} width={coreRect.w} height={coreRect.h} fill="none" stroke={WALL} strokeWidth={T_UNIT} />
        <rect x={drawing.lobby.x} y={drawing.lobby.y} width={drawing.lobby.w} height={drawing.lobby.h} fill="none" stroke={WALL} strokeWidth={T_ROOM} />
        <rect x={P.x} y={P.y} width={P.w} height={P.h} fill="none" stroke={WALL} strokeWidth={T_OUTER} />
        {units.flatMap((u) => glassOf(u).map((w, j) => <Glass key={`${u.code}-${j}`} r={w} />))}
      </g>
      {units.map((u) => (
        <g key={u.code}>
          <Doorways u={u} />
          {u.openings
            .filter((o) => o.kind === 'entry')
            .map((o, i) => (
              <Entry key={i} o={o} u={u} />
            ))}
        </g>
      ))}

      {/* Furniture. */}
      <g filter="url(#fp-raise-item)">
        {rooms.map(({ f }, i) => (
          <g key={i} transform={f.transform}>
            {f.items}
          </g>
        ))}
        <CoreItems drawing={drawing} />
      </g>

      {/* Daylight from the north-west. */}
      <rect x={P.x - 6} y={P.y - 6} width={P.w + 12} height={P.h + 12} fill="url(#fp-light)" style={{ mixBlendMode: 'soft-light' }} pointerEvents="none" />

      {/* Room names on open floor. */}
      {!compact &&
        rooms.map(({ room, f }, i) => {
          if (!f.label || room.type === 'bath') return null;
          const t = room.name.toUpperCase();
          const tw = t.length * 6.6 + 4;
          if (Math.min(room.w, room.h) < 40 || room.w < tw + 10) return null;
          // Keep the name inside its own room.
          const [lx, ly] = f.at(f.label);
          const x = Math.min(Math.max(lx, room.x + tw / 2 + 6), room.x + room.w - tw / 2 - 6);
          const y = Math.min(Math.max(ly, room.y + 16), room.y + room.h - 9);
          return (
            <text
              key={i}
              x={x}
              y={y}
              textAnchor="middle"
              fontSize={9}
              letterSpacing={1.3}
              fontWeight={700}
              fill={LABEL}
              stroke="rgba(250,245,236,.75)"
              strokeWidth={2.6}
              paintOrder="stroke"
            >
              {t}
            </text>
          );
        })}
    </svg>
  );
});

const TONE: Record<UnitStatus, string> = { available: '#5fd3a6', hold: '#f2b86b', sold: '#8a93a8' };
const BRASS = '#e3b873';

/** Hover layer: hit areas, the picked home's glow, and dimming of sold or filtered-out homes. */
export function PlanOverlay({
  drawing,
  status,
  dimmed,
  active,
  onHover,
  onPick,
}: {
  drawing: FloorDrawing;
  /** Status by slot code. */
  status: Record<string, UnitStatus>;
  /** Slot codes hidden by the filters. */
  dimmed: Set<string>;
  active: string | null;
  onHover: (code: string | null) => void;
  onPick: (code: string) => void;
}) {
  const { width: W, height: H } = drawing;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block size-full">
      <defs>
        <filter id="fp-glow" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      {drawing.units.map((u) => {
        const r = u.rect;
        const st = status[u.code] ?? 'sold';
        const off = dimmed.has(u.code);
        const on = active === u.code;
        const extent = [r, ...u.outdoor];
        return (
          <g
            key={u.code}
            className="cursor-pointer"
            onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(u.code)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(null)}
            onClick={() => onPick(u.code)}
          >
            {extent.map((x, i) => (
              <rect
                key={i}
                x={x.x}
                y={x.y}
                width={x.w}
                height={x.h}
                fill="#0b1120"
                style={{ opacity: off ? 0.6 : st === 'sold' ? 0.3 : 0, transition: 'opacity .3s ease' }}
              />
            ))}
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={on ? 'rgba(240,207,150,.10)' : 'transparent'} style={{ transition: 'fill .25s ease' }} />
            <g style={{ opacity: on ? 1 : 0, transition: 'opacity .25s ease' }} pointerEvents="none">
              <rect x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} rx={6} fill="none" stroke={on ? TONE[st] : BRASS} strokeWidth={10} opacity={0.55} filter="url(#fp-glow)" />
              <rect x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} rx={6} fill="none" stroke={BRASS} strokeWidth={3} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
