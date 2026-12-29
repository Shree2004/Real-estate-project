import { memo } from 'react';
import { innerPoint, type UnitStatus } from '@re/shared';
import { pathOf, SCALE, type FloorDrawing, type PlanOpening, type PlanUnit, type Rect, type Side } from './plans';

/**
 * The floor as an architect's skeleton: each home a block of colour by its
 * status, walls as fine pale lines with gaps for the doors, glass in the
 * windows, balconies outside. No furniture, so the shape of each home reads at
 * a glance. Drawn once per floor; the hover layer sits on top.
 */

// (The admin panel shows the same plan on white, and sets these there.)
const WALL = 'var(--fp-wall, #e9e6df)';
const GLASS = 'var(--fp-glass, #a9c8e6)';
const SLAB = 'var(--fp-slab, #161b27)';
const CORE = 'var(--fp-core, #1c2230)';
const LOBBY = 'var(--fp-lobby, #262e3f)';
const BALCONY = 'var(--fp-balcony, #33405a)';
const RAIL = 'var(--fp-rail, #94a3bd)';
const INK = 'var(--fp-ink, rgba(236,234,228,.78))';
const EDGE = 'var(--fp-edge, rgba(240,238,232,.75))';
const COMPASS = 'var(--fp-edge, #e2e8f4)';
const ENTRY = 'var(--fp-entry, #e3b873)';

/** Each home's colour by status: green is open, amber held, slate sold. */
export const FILL: Record<UnitStatus, string> = { available: 'var(--fp-open, #2a7566)', hold: 'var(--fp-hold, #8a6733)', sold: 'var(--fp-sold, #3a455d)' };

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
          // The front door is drawn in brass, with a tag outside it, so you can see where you come in.
          const [tx, ty] = vertical ? [cx - inward * 24, cy] : [cx, cy - inward * 14];
          return (
            <g key={i}>
              <R box={span(o, T_UNIT + 1.6)} fill={fill} />
              <path d={`M ${x0} ${y0} L ${lx} ${ly} A ${w} ${w} 0 0 ${(vertical ? inward > 0 : inward < 0) ? 1 : 0} ${ex} ${ey} Z`} fill={ENTRY} fillOpacity={0.22} />
              <line x1={x0} y1={y0} x2={lx} y2={ly} stroke={ENTRY} strokeWidth={2} />
              <path
                d={`M ${lx} ${ly} A ${w} ${w} 0 0 ${(vertical ? inward > 0 : inward < 0) ? 1 : 0} ${ex} ${ey}`}
                fill="none"
                stroke={ENTRY}
                strokeWidth={1.2}
              />
              <R box={span(o, T_UNIT + 1.2)} fill={ENTRY} />
              <g transform={`translate(${tx} ${ty})`}>
                <rect x={-18} y={-7.5} width={36} height={15} rx={4} fill={ENTRY} />
                <text y={3.7} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--fp-entry-ink, #10141d)">
                  Entry
                </text>
              </g>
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

/** The size (in plan units) a name can have to fit this wide: 12 px on screen if it can, 9.5 at the least, or none. */
function fitText(t: string, w: number, k: number) {
  const size = Math.min(12 / k, w / (t.length * 0.53));
  return size * k >= 9.5 ? size : null;
}

/** Stairs, lifts, shafts and the lift lobby, drawn as lines, each with its name. */
function Core({ drawing, k }: { drawing: FloorDrawing; k: number }) {
  const line = { stroke: WALL, strokeOpacity: 0.55, strokeWidth: 1 };
  const inset = (r: Rect, d: number): Rect => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
  const label = (r: Rect, t: string, y = r.y + r.h / 2, room = r.w - 4) => {
    const size = fitText(t, room, k);
    return (
      size && (
        <text x={r.x + r.w / 2} y={y + size * 0.36} textAnchor="middle" fontSize={size} fontWeight={500} fill={INK}>
          {t}
        </text>
      )
    );
  };
  return (
    <g>
      <R box={drawing.coreBox} fill={CORE} />
      {drawing.core.map((c, i) => {
        const r = c.rect;
        if (c.kind === 'lobby')
          return (
            <g key={i}>
              <R box={r} fill={LOBBY} />
              {/* (The front doors' tags stand at both ends of it.) */}
              {label(r, c.label, undefined, r.w - 90)}
            </g>
          );
        if (c.kind === 'lift') {
          const b = inset(r, 5);
          return (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" {...line} />
              <path d={`M ${b.x} ${b.y} L ${b.x + b.w} ${b.y + b.h} M ${b.x + b.w} ${b.y} L ${b.x} ${b.y + b.h}`} {...line} strokeOpacity={0.25} />
              {label(b, c.label)}
            </g>
          );
        }
        if (c.kind === 'stair') {
          // Two flights side by side, treads across, a landing at the top.
          const b = inset(r, 5);
          const land = 16;
          const n = Math.floor((b.h - land) / 8);
          return (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" {...line} />
              {Array.from({ length: n }, (_, k) => (
                <line key={k} x1={b.x} x2={b.x + b.w} y1={b.y + land + k * 8} y2={b.y + land + k * 8} {...line} strokeOpacity={0.3} />
              ))}
              <line x1={b.x + b.w / 2} x2={b.x + b.w / 2} y1={b.y + land} y2={b.y + b.h} {...line} strokeWidth={T_ROOM} strokeOpacity={0.7} />
              {label(b, c.label.replace('Staircase', 'Stairs'), b.y + land / 2)}
            </g>
          );
        }
        // Shaft (fire exit): hatched.
        const b = inset(r, 5);
        const id = `fp-shaft-${i}`;
        return (
          <g key={i}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" {...line} />
            <clipPath id={id}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} />
            </clipPath>
            <g clipPath={`url(#${id})`}>
              {Array.from({ length: Math.ceil((b.w + b.h) / 9) }, (_, k) => (
                <line key={k} x1={b.x + k * 9} y1={b.y} x2={b.x + k * 9 - b.h} y2={b.y + b.h} {...line} strokeOpacity={0.15} />
              ))}
            </g>
            {label(b, c.label)}
          </g>
        );
      })}
    </g>
  );
}

/** The still drawing: homes by status, walls, glass, room names. */
export const PlanArt = memo(function PlanArt({
  drawing,
  k,
  status,
}: {
  drawing: FloorDrawing;
  /** Pixels on screen to a unit of the plan: names are sized by it, and left out where they'd be too small. */
  k: number;
  /** Status by slot code. */
  status: Record<string, UnitStatus>;
}) {
  const { width: W, height: H, plate: P, edges, units } = drawing;
  const fillOf = (u: PlanUnit) => FILL[status[u.code] ?? 'sold'];
  const slab = pathOf(drawing.slab);
  const edge = (side: Side) => {
    const t = edges[side];
    const c = { fontSize: Math.min(13 / k, 32), fontWeight: 500, fill: EDGE, textAnchor: 'middle' as const };
    if (side === 'top') return <text {...c} x={W / 2} y={P.y - 20}>{t}</text>;
    if (side === 'bottom') return <text {...c} x={W / 2} y={P.y + P.h + 66}>{t}</text>;
    const x = side === 'left' ? P.x - 44 : P.x + P.w + 52;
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
      {k > 0.5 && (
        <g transform={`translate(${W - 30} 40)`} opacity={0.6}>
          <circle r={18} fill="none" stroke={COMPASS} strokeWidth={1} />
          <path d="M 0 -14 L 5.5 5 L 0 1.5 L -5.5 5 Z" fill={COMPASS} />
          <text y={-23} textAnchor="middle" fontSize={10} fontWeight={700} fill={COMPASS}>
            N
          </text>
        </g>
      )}

      {/* The slab, lifted off the ground by a soft shadow. */}
      <path d={slab} transform="translate(10 24)" fill="#000" style={{ opacity: 'var(--fp-shadow, 0.5)' }} filter="url(#fp-slab-shadow)" />
      <path d={slab} fill={SLAB} />

      {/* Balconies outside, then each home in its colour. */}
      {units.flatMap((u) => u.outdoor.map((b, i) => <path key={`${u.code}${i}`} d={pathOf(b.poly)} fill={BALCONY} stroke={RAIL} strokeWidth={1.4} />))}
      {units.map((u) => (
        <path key={u.code} d={pathOf(u.outline)} fill={fillOf(u)} />
      ))}
      <Core drawing={drawing} k={k} />

      {/* Walls. */}
      <g fill="none" stroke={WALL} strokeLinejoin="miter">
        {units.flatMap((u) => u.rooms.map((room, i) => <path key={`${u.code}${i}`} d={pathOf(room.poly)} strokeWidth={T_ROOM} />))}
        {units.map((u) => (
          <path key={u.code} d={pathOf(u.outline)} strokeWidth={T_UNIT} />
        ))}
        <R box={drawing.coreBox} strokeWidth={T_UNIT} />
        {drawing.core
          .filter((c) => c.kind === 'lobby')
          .map((c, i) => (
            <R key={i} box={c.rect} strokeWidth={T_ROOM} />
          ))}
        <path d={slab} strokeWidth={T_OUTER} />
      </g>
      {/* The plan's thick walls, and its ducts crossed through. */}
      {units.flatMap((u) => {
        const at = (b: { x: number; y: number; w: number; h: number }): Rect => ({ x: u.rect.x + b.x * SCALE, y: u.rect.y + b.y * SCALE, w: b.w * SCALE, h: b.h * SCALE });
        return [
          ...(u.layout.shafts ?? []).map((b, i) => {
            const r = at(b);
            return (
              <g key={`${u.code}s${i}`}>
                <R box={r} fill={SLAB} stroke={WALL} strokeWidth={T_ROOM} />
                <path d={`M ${r.x} ${r.y} L ${r.x + r.w} ${r.y + r.h} M ${r.x + r.w} ${r.y} L ${r.x} ${r.y + r.h}`} stroke={WALL} strokeOpacity={0.35} strokeWidth={0.8} />
              </g>
            );
          }),
          ...(u.layout.solids ?? []).map((b, i) => <R key={`${u.code}w${i}`} box={at(b)} fill={WALL} fillOpacity={0.9} />),
        ];
      })}
      {units.map((u) => (
        <Openings key={u.code} u={u} fill={fillOf(u)} />
      ))}

      <path d={slab} fill="url(#fp-light)" style={{ opacity: 'var(--fp-light, 1)' }} pointerEvents="none" />

      {/* Room names, where they fit; the home's own name takes its living room. */}
      {k > 0 &&
        units.flatMap((u) =>
          u.rooms.map((room, i) => {
            // (The front door's own tag speaks for the foyer.)
            if (room.type === 'bath' || room.type === 'foyer' || i === u.badge.room) return null;
            if (Math.min(room.w, room.h) < 34) return null;
            // On one line if it fits, else a word to a line.
            const one = fitText(room.name, room.w - 12, k);
            const lines = one ? [room.name] : room.name.split(' ');
            const size = one ?? Math.min(...lines.map((w) => fitText(w, room.w - 12, k) ?? 0));
            if (!size) return null;
            const [x, y] = innerPoint(room.poly);
            return (
              <text key={`${u.code}${i}`} x={x} y={y + size * (0.36 - (lines.length - 1) * 0.6)} textAnchor="middle" fontSize={size} fontWeight={500} fill={INK}>
                {lines.map((line, n) => (
                  <tspan key={n} x={x} dy={n ? size * 1.2 : 0}>
                    {line}
                  </tspan>
                ))}
              </text>
            );
          }),
        )}
    </svg>
  );
});

const BRASS = 'var(--fp-pick, #e3b873)';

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
        const off = dimmed.has(u.code);
        const on = active === u.code;
        const extent = [u.outline, ...u.outdoor.map((b) => b.poly)];
        const home = pathOf(u.outline);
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
                <path d={pathOf(x)} fill="#070d1c" style={{ opacity: off ? 0.62 : 0, transition: 'opacity .3s ease' }} />
                <path d={pathOf(x)} fill="var(--fp-lit, #e4ecf7)" style={{ opacity: on ? 'var(--fp-lit-by, 0.2)' : 0, transition: 'opacity .25s ease' }} />
              </g>
            ))}
            <path d={home} fill="transparent" />
            <g style={{ opacity: on ? 1 : 0, transition: 'opacity .25s ease' }} pointerEvents="none">
              <path d={home} fill="none" stroke={BRASS} strokeWidth={10} strokeLinejoin="round" style={{ opacity: 'calc(var(--fp-light, 1) * 0.4)' }} filter="url(#fp-glow)" />
              <path d={home} fill="none" stroke={BRASS} strokeWidth={2.5} strokeLinejoin="round" />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
