import { memo } from 'react';
import { innerPoint, type UnitStatus } from '@re/shared';
import { pathOf, type FloorDrawing, type PlanOpening, type PlanUnit, type Rect, type Side } from './plans';

/**
 * The floor as an architect's skeleton: each home a block of colour by its
 * status, walls as fine pale lines with gaps for the doors, glass in the
 * windows, balconies outside. No furniture, so the shape of each home reads at
 * a glance. Drawn once per floor; the hover layer sits on top.
 */

const WALL = '#dfe7f2';
const GLASS = '#9cc4ea';
const SLAB = '#0c1a36';
const CORE = '#0f2246';
const LOBBY = '#142e5c';
const BALCONY = '#1a4580';
const RAIL = '#6b95cc';
const INK = 'rgba(223,231,242,.62)';

/** Each home's colour by status: teal is free, amber held, deep navy sold. */
export const FILL: Record<UnitStatus, string> = { available: '#227a73', hold: '#7a5f31', sold: '#183a70' };

const T_ROOM = 2.6;
const T_UNIT = 4.4;
const T_OUTER = 6;

/** A stretch of wall an opening takes, as a box `t` thick. */
function span(o: PlanOpening, t: number): Rect {
  const [ax, ay] = o.a;
  const [bx, by] = o.b;
  return Math.abs(ay - by) < 0.5
    ? { x: Math.min(ax, bx), y: ay - t / 2, w: Math.abs(bx - ax), h: t }
    : { x: ax - t / 2, y: Math.min(ay, by), w: t, h: Math.abs(by - ay) };
}

const R = ({ box: r, ...p }: { box: Rect } & React.SVGProps<SVGRectElement>) => <rect x={r.x} y={r.y} width={r.w} height={r.h} {...p} />;

/** Openings cut into the walls: doorways as gaps, the front door with its swing, glass in the windows. */
function Openings({ u, fill }: { u: PlanUnit; fill: string }) {
  return (
    <g>
      {u.openings.map((o, i) => {
        if (o.kind === 'door' || o.kind === 'open') return <R key={i} box={span(o, T_ROOM + 1.6)} fill={fill} />;
        if (o.kind === 'entry') {
          const w = Math.abs(o.b[1] - o.a[1]) || Math.abs(o.b[0] - o.a[0]);
          const vertical = Math.abs(o.b[0] - o.a[0]) < 0.5;
          const [x0, y0] = o.a;
          const cx = (o.a[0] + o.b[0]) / 2;
          const cy = (o.a[1] + o.b[1]) / 2;
          const inward = vertical ? (cx > u.rect.x + u.rect.w / 2 ? -1 : 1) : cy > u.rect.y + u.rect.h / 2 ? -1 : 1;
          // Leaf hinged on the first jamb, opening into the home.
          const [lx, ly] = vertical ? [x0 + inward * w, y0] : [x0, y0 + inward * w];
          const [ex, ey] = o.b;
          return (
            <g key={i}>
              <R box={span(o, T_UNIT + 1.6)} fill={fill} />
              <line x1={x0} y1={y0} x2={lx} y2={ly} stroke={WALL} strokeWidth={1.2} strokeOpacity={0.8} />
              <path
                d={`M ${lx} ${ly} A ${w} ${w} 0 0 ${(vertical ? inward > 0 : inward < 0) ? 1 : 0} ${ex} ${ey}`}
                fill="none"
                stroke={WALL}
                strokeOpacity={0.35}
                strokeWidth={0.8}
                strokeDasharray="2.5 2.5"
              />
            </g>
          );
        }
        // Window or balcony door: glass set in the outer wall.
        const r = span(o, T_OUTER + 1);
        const h = r.w > r.h;
        return (
          <g key={i}>
            <R box={r} fill={SLAB} />
            <R box={r} fill={GLASS} fillOpacity={0.28} />
            {h ? (
              <line x1={r.x} x2={r.x + r.w} y1={r.y + r.h / 2} y2={r.y + r.h / 2} stroke={GLASS} strokeWidth={1.1} />
            ) : (
              <line y1={r.y} y2={r.y + r.h} x1={r.x + r.w / 2} x2={r.x + r.w / 2} stroke={GLASS} strokeWidth={1.1} />
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Lifts, stairs, lobby and services, drawn as lines. */
function Core({ drawing, compact }: { drawing: FloorDrawing; compact: boolean }) {
  const { lifts: L, lobby: B, services: S } = drawing;
  const line = { stroke: WALL, strokeOpacity: 0.55, strokeWidth: 1 };
  const lift = (x: number, y: number) => (
    <g key={x}>
      <rect x={x} y={y} width={44} height={44} fill="none" {...line} />
      <path d={`M ${x} ${y} L ${x + 44} ${y + 44} M ${x + 44} ${y} L ${x} ${y + 44}`} {...line} strokeOpacity={0.35} />
    </g>
  );
  const stair = (r: Rect, key: string) => {
    const n = Math.floor(r.h / 10);
    return (
      <g key={key}>
        <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" {...line} />
        {Array.from({ length: n - 1 }, (_, i) => (
          <line key={i} x1={r.x} x2={r.x + r.w} y1={r.y + (i + 1) * 10} y2={r.y + (i + 1) * 10} {...line} strokeOpacity={0.3} />
        ))}
        <line x1={r.x + r.w / 2} x2={r.x + r.w / 2} y1={r.y} y2={r.y + r.h} {...line} strokeWidth={T_ROOM} strokeOpacity={0.7} />
      </g>
    );
  };
  const label = (r: Rect, t: string) =>
    !compact && (
      <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 3} textAnchor="middle" fontSize={7.5} letterSpacing={1.6} fontWeight={600} fill={INK}>
        {t}
      </text>
    );
  return (
    <g>
      <R box={L} fill={CORE} />
      {lift(L.x + 12, L.y + 14)}
      {lift(L.x + L.w - 56, L.y + 14)}
      {stair({ x: L.x + 12, y: L.y + 76, w: L.w - 24, h: L.h - 88 }, 's1')}
      <R box={B} fill={LOBBY} />
      {label(B, 'LIFT LOBBY')}
      <R box={S} fill={CORE} />
      {stair({ x: S.x + 12, y: S.y + 12, w: S.w - 24, h: 100 }, 's2')}
      <g>
        <rect x={S.x + 12} y={S.y + 124} width={S.w - 24} height={S.h - 136} fill="none" {...line} />
        <clipPath id="fp-svc">
          <rect x={S.x + 12} y={S.y + 124} width={S.w - 24} height={S.h - 136} />
        </clipPath>
        <g clipPath="url(#fp-svc)">
          {Array.from({ length: 30 }, (_, i) => (
            <line key={i} x1={S.x + i * 9} y1={S.y + 124} x2={S.x + i * 9 - 120} y2={S.y + 244} {...line} strokeOpacity={0.18} />
          ))}
        </g>
      </g>
    </g>
  );
}

/** The still drawing: homes by status, walls, glass, room names. */
export const PlanArt = memo(function PlanArt({
  drawing,
  compact,
  status,
}: {
  drawing: FloorDrawing;
  compact: boolean;
  /** Status by slot code. */
  status: Record<string, UnitStatus>;
}) {
  const { width: W, height: H, plate: P, edges, units } = drawing;
  const fillOf = (u: PlanUnit) => FILL[status[u.code] ?? 'sold'];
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
      <defs>
        <filter id="fp-slab-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
        <radialGradient id="fp-light" cx="22%" cy="10%" r="100%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.10" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </radialGradient>
      </defs>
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

      {/* The slab, lifted off the ground by a soft shadow. */}
      <rect x={P.x + 10} y={P.y + 24} width={P.w} height={P.h} fill="#000" opacity={0.5} filter="url(#fp-slab-shadow)" />
      <R box={P} fill={SLAB} />

      {/* Balconies outside, then each home in its colour. */}
      {units.flatMap((u) => u.outdoor.map((b, i) => <path key={`${u.code}${i}`} d={pathOf(b.poly)} fill={BALCONY} stroke={RAIL} strokeWidth={1.4} />))}
      {units.map((u) => (
        <R key={u.code} box={u.rect} fill={fillOf(u)} />
      ))}
      <Core drawing={drawing} compact={compact} />

      {/* Walls. */}
      <g fill="none" stroke={WALL} strokeLinejoin="miter">
        {units.flatMap((u) => u.rooms.map((room, i) => <path key={`${u.code}${i}`} d={pathOf(room.poly)} strokeWidth={T_ROOM} />))}
        {units.map((u) => (
          <R key={u.code} box={u.rect} strokeWidth={T_UNIT} />
        ))}
        <R box={coreRect} strokeWidth={T_UNIT} />
        <R box={drawing.lobby} strokeWidth={T_ROOM} />
        <R box={P} strokeWidth={T_OUTER} />
      </g>
      {units.map((u) => (
        <Openings key={u.code} u={u} fill={fillOf(u)} />
      ))}

      <R box={P} fill="url(#fp-light)" pointerEvents="none" />

      {/* Room names, where they fit; the home's own name takes its living room. */}
      {!compact &&
        units.flatMap((u) =>
          u.rooms.map((room, i) => {
            if (room.type === 'bath' || i === u.badge.room) return null;
            const t = room.name.toUpperCase();
            const tw = t.length * 5.4 + 4;
            if (Math.min(room.w, room.h) < 34 || room.w < tw + 10) return null;
            const [x, y] = innerPoint(room.poly);
            return (
              <text key={`${u.code}${i}`} x={x} y={y + 3} textAnchor="middle" fontSize={8} letterSpacing={1.4} fontWeight={600} fill={INK}>
                {t}
              </text>
            );
          }),
        )}
    </svg>
  );
});

const BRASS = '#e3b873';

/** Hover layer: hit areas, the picked home lit up, and dimming of homes the filters hide. */
export function PlanOverlay({
  drawing,
  dimmed,
  active,
  onHover,
  onPick,
}: {
  drawing: FloorDrawing;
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
              <g key={i}>
                <rect x={x.x} y={x.y} width={x.w} height={x.h} fill="#070d1c" style={{ opacity: off ? 0.62 : 0, transition: 'opacity .3s ease' }} />
                <rect x={x.x} y={x.y} width={x.w} height={x.h} fill="#e4ecf7" style={{ opacity: on ? 0.2 : 0, transition: 'opacity .25s ease' }} />
              </g>
            ))}
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" />
            <g style={{ opacity: on ? 1 : 0, transition: 'opacity .25s ease' }} pointerEvents="none">
              <rect x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} rx={4} fill="none" stroke={BRASS} strokeWidth={10} opacity={0.4} filter="url(#fp-glow)" />
              <rect x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} rx={4} fill="none" stroke={BRASS} strokeWidth={2.5} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
