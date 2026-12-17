import type { ReactNode } from 'react';
import type { PlanRoom, PlanUnit, Rect, Side } from './plans';

/**
 * Top-down furniture for the plan, like a rendered architectural model.
 * Each room is furnished in its own frame: origin at the room's centre, the
 * "back wall" at the top (y = −H/2). The frame is then turned to face the real
 * room, so beds face the windows and kitchens hug the inner walls.
 */

export const MAT = {
  linen: '#f8f4ec',
  pillow: '#fffdf8',
  fabric: '#e4dacb',
  fabricDark: '#cfc2ad',
  wood: '#7f6248',
  woodLight: '#a88a6b',
  stone: '#ece6dc',
  ceramic: '#fbfaf7',
  metal: '#c9cdd0',
  water: '#dbe8ee',
  sage: '#879b8f',
  cognac: '#b88b63',
  rug: '#b5a088',
  rugSage: '#a3b09c',
  leaf: '#6c8c59',
  leafLight: '#89aa70',
  pot: '#8a7864',
  dark: '#3a3632',
};

export interface Furnished {
  /** Rugs: flat on the floor, no height. */
  flat: ReactNode;
  /** Pieces with height (they get the raised look). */
  items: ReactNode;
  /** Where the room's name goes, on open floor; null for none. */
  label: [number, number] | null;
}

const ANGLE: Record<Side, number> = { top: 0, right: 90, bottom: 180, left: 270 };
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Sides of the room that are the building's outside wall. */
export function roomFacades(room: Rect, u: PlanUnit): Side[] {
  const r = u.rect;
  const out: Side[] = [];
  if (u.facades.includes('top') && Math.abs(room.y - r.y) < 0.5) out.push('top');
  if (u.facades.includes('bottom') && Math.abs(room.y + room.h - (r.y + r.h)) < 0.5) out.push('bottom');
  if (u.facades.includes('left') && Math.abs(room.x - r.x) < 0.5) out.push('left');
  if (u.facades.includes('right') && Math.abs(room.x + room.w - (r.x + r.w)) < 0.5) out.push('right');
  return out;
}

const plant = (x: number, y: number, r = 7) => (
  <g key={`p${x},${y}`}>
    <circle cx={x} cy={y} r={r * 0.62} fill={MAT.pot} />
    <circle cx={x - r * 0.35} cy={y - r * 0.2} r={r * 0.55} fill={MAT.leaf} />
    <circle cx={x + r * 0.35} cy={y - r * 0.1} r={r * 0.5} fill={MAT.leafLight} />
    <circle cx={x} cy={y + r * 0.35} r={r * 0.5} fill={MAT.leaf} />
  </g>
);

function bedroom(W: number, H: number, master: boolean): Omit<Furnished, 'label'> & { label: [number, number] } {
  const bw = Math.min(master ? 56 : 46, W - 36);
  const bl = Math.min(master ? 64 : 58, H * 0.62);
  const top = -H / 2 + 4;
  const foot = top + bl;
  const robe = H > bl + 46;
  const ns = W > bw + 38;
  return {
    flat: <rect x={-bw / 2 - 16} y={top + bl * 0.4} width={bw + 32} height={bl * 0.82} rx={2} fill={master ? MAT.rugSage : MAT.rug} opacity={0.7} />,
    items: (
      <>
        <rect x={-bw / 2 - 2} y={top - 1} width={bw + 4} height={6} rx={1.5} fill={MAT.woodLight} />
        <rect x={-bw / 2} y={top + 3} width={bw} height={bl - 3} rx={3} fill={MAT.linen} />
        <rect x={-bw / 2 + 4} y={top + 7} width={bw / 2 - 6} height={10} rx={3} fill={MAT.pillow} />
        <rect x={2} y={top + 7} width={bw / 2 - 6} height={10} rx={3} fill={MAT.pillow} />
        <rect x={-bw / 2} y={top + bl * 0.34} width={bw} height={bl * 0.66 - 1} rx={3} fill={MAT.fabric} />
        <rect x={-bw / 2} y={top + bl * 0.34} width={bw} height={3} fill={MAT.pillow} opacity={0.8} />
        <rect x={-bw / 2} y={top + bl * 0.76} width={bw} height={bl * 0.13} fill={master ? MAT.sage : MAT.cognac} />
        {ns && (
          <>
            <rect x={-bw / 2 - 15} y={top} width={11} height={11} rx={1.5} fill={MAT.woodLight} />
            <rect x={bw / 2 + 4} y={top} width={11} height={11} rx={1.5} fill={MAT.woodLight} />
            <circle cx={-bw / 2 - 9.5} cy={top + 5.5} r={3.4} fill="#fff4dc" />
            <circle cx={bw / 2 + 9.5} cy={top + 5.5} r={3.4} fill="#fff4dc" />
          </>
        )}
        {robe && (
          <g>
            <rect x={-W * 0.34} y={H / 2 - 17} width={W * 0.68} height={13} rx={1} fill={MAT.stone} />
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1={-W * 0.34 + W * 0.68 * f} x2={-W * 0.34 + W * 0.68 * f} y1={H / 2 - 17} y2={H / 2 - 4} stroke="rgba(0,0,0,.12)" strokeWidth={0.7} />
            ))}
          </g>
        )}
        {!ns && W > 60 && H > 80 && plant(W / 2 - 11, -H / 2 + 12, 6)}
        {/* Big rooms: a reading corner by the window. */}
        {W > 130 && H > 110 && (
          <g>
            <rect x={W / 2 - 34} y={H / 2 - 36} width={22} height={22} rx={5} fill={MAT.fabricDark} />
            <rect x={W / 2 - 31} y={H / 2 - 33} width={16} height={14} rx={3} fill={MAT.fabric} />
            <circle cx={W / 2 - 46} cy={H / 2 - 20} r={6} fill={MAT.woodLight} />
            {plant(-W / 2 + 13, H / 2 - 13, 7)}
          </g>
        )}
      </>
    ),
    label: [0, Math.min(H / 2 - 10, (foot + (robe ? H / 2 - 17 : H / 2)) / 2 + 3)],
  };
}

function sofa(x: number, y: number, w: number, faceUp: boolean) {
  const d = 20;
  const y0 = faceUp ? y : y - d;
  const back = faceUp ? y0 + d - 6 : y0;
  const seat = faceUp ? y0 : y0 + 6;
  const n = w > 54 ? 3 : 2;
  const cw = (w - 12) / n;
  return (
    <g>
      <rect x={x - w / 2} y={y0} width={w} height={d} rx={4} fill={MAT.fabricDark} />
      <rect x={x - w / 2} y={back} width={w} height={6} rx={3} fill={MAT.fabric} />
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={x - w / 2 + 6 + i * cw + 0.8} y={seat + 1} width={cw - 1.6} height={d - 8} rx={2.5} fill={MAT.fabric} />
      ))}
      <rect x={x - w / 2} y={y0} width={6} height={d} rx={3} fill={MAT.fabric} />
      <rect x={x + w / 2 - 6} y={y0} width={6} height={d} rx={3} fill={MAT.fabric} />
    </g>
  );
}

function dining(cx: number, cy: number, long: number, vertical: boolean) {
  const tl = Math.max(32, Math.min(long, 50));
  const tw = 22;
  const w = vertical ? tw : tl;
  const h = vertical ? tl : tw;
  const per = tl > 40 ? 3 : 2;
  const chairs: ReactNode[] = [];
  for (let i = 0; i < per; i++) {
    const t = (i + 0.5) / per - 0.5;
    if (vertical) {
      chairs.push(<rect key={`l${i}`} x={cx - w / 2 - 11} y={cy + t * h - 4.5} width={9} height={9} rx={2} fill={MAT.stone} />);
      chairs.push(<rect key={`r${i}`} x={cx + w / 2 + 2} y={cy + t * h - 4.5} width={9} height={9} rx={2} fill={MAT.stone} />);
    } else {
      chairs.push(<rect key={`t${i}`} x={cx + t * w - 4.5} y={cy - h / 2 - 11} width={9} height={9} rx={2} fill={MAT.stone} />);
      chairs.push(<rect key={`b${i}`} x={cx + t * w - 4.5} y={cy + h / 2 + 2} width={9} height={9} rx={2} fill={MAT.stone} />);
    }
  }
  return (
    <g>
      {chairs}
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={2} fill={MAT.wood} />
      <circle cx={cx} cy={cy} r={3.2} fill={MAT.leafLight} />
    </g>
  );
}

function living(W: number, H: number): Furnished {
  if (W >= H) {
    const lx = -W / 4;
    const dx = W / 4;
    const sw = Math.min(66, W / 2 - 26);
    return {
      flat: <rect x={lx - W / 4 + 12} y={-H / 2 + 26} width={W / 2 - 24} height={H - 46} rx={2} fill={MAT.rug} opacity={0.65} />,
      items: (
        <>
          <rect x={lx - 26} y={-H / 2 + 4} width={52} height={8} rx={1} fill={MAT.wood} />
          <rect x={lx - 18} y={-H / 2 + 5.5} width={36} height={2.5} fill={MAT.dark} />
          <rect x={lx - 16} y={-6} width={32} height={15} rx={2} fill={MAT.woodLight} />
          {sofa(lx, H / 2 - 30, sw, true)}
          {dining(dx, 2, H - 60, true)}
          {plant(W / 2 - 12, -H / 2 + 12, 7)}
          {plant(-W / 2 + 12, H / 2 - 12, 6)}
        </>
      ),
      label: [lx, 22],
    };
  }
  const ly = -H / 4;
  return {
    flat: <rect x={-W / 2 + 14} y={-H / 2 + 22} width={W - 28} height={H / 2 - 30} rx={2} fill={MAT.rug} opacity={0.65} />,
    items: (
      <>
        <rect x={-26} y={-H / 2 + 4} width={52} height={8} rx={1} fill={MAT.wood} />
        <rect x={-18} y={-H / 2 + 5.5} width={36} height={2.5} fill={MAT.dark} />
        <rect x={-16} y={ly - 4} width={32} height={14} rx={2} fill={MAT.woodLight} />
        {sofa(0, ly + 16, Math.min(66, W - 30), true)}
        {dining(0, H / 4 + 6, W - 50, false)}
        {plant(W / 2 - 12, H / 2 - 12, 7)}
      </>
    ),
    label: [0, ly - 14],
  };
}

function kitchen(W: number, H: number): Furnished {
  const d = 15;
  const island = W > 80 && H > 80;
  return {
    flat: null,
    items: (
      <>
        <rect x={-W / 2 + 3} y={-H / 2 + 3} width={W - 6} height={d} fill={MAT.stone} />
        {H > 46 && <rect x={-W / 2 + 3} y={-H / 2 + 3} width={d} height={H - 6} fill={MAT.stone} />}
        <rect x={W / 2 - 30} y={-H / 2 + 5} width={22} height={11} rx={1} fill={MAT.dark} />
        {[0, 1].flatMap((i) =>
          [0, 1].map((j) => <circle key={`${i}${j}`} cx={W / 2 - 24.5 + i * 11} cy={-H / 2 + 8 + j * 5} r={2.1} fill="none" stroke="#8d877f" strokeWidth={0.8} />),
        )}
        {H > 46 && <rect x={-W / 2 + 5} y={-6} width={11} height={17} rx={3} fill={MAT.metal} />}
        <rect x={-W / 2 + 3} y={H / 2 - 21} width={17} height={18} rx={1} fill="#e3e6e7" />
        {island && (
          <>
            <rect x={-6} y={4} width={40} height={18} rx={2} fill={MAT.stone} />
            {[-1, 0, 1].map((i) => (
              <circle key={i} cx={14 + i * 12} cy={30} r={4} fill={MAT.woodLight} />
            ))}
          </>
        )}
      </>
    ),
    label: [d / 2 + 2, island ? -16 : d / 2 + 4],
  };
}

function bath(W: number, H: number): Furnished {
  const tub = H > 55 && W > 54;
  return {
    flat: null,
    items: (
      <>
        <rect x={-W / 2 + 5} y={-H / 2 + 3} width={15} height={6} rx={1.5} fill={MAT.ceramic} />
        <ellipse cx={-W / 2 + 12.5} cy={-H / 2 + 15} rx={6} ry={7.5} fill={MAT.ceramic} />
        <rect x={W / 2 - 29} y={-H / 2 + 3} width={26} height={13} rx={1} fill={MAT.stone} />
        <ellipse cx={W / 2 - 16} cy={-H / 2 + 9.5} rx={6.5} ry={4} fill={MAT.ceramic} stroke="rgba(0,0,0,.1)" strokeWidth={0.6} />
        {tub ? (
          <g>
            <rect x={-W / 2 + 3} y={H / 2 - 25} width={Math.min(W - 6, 58)} height={22} rx={7} fill={MAT.ceramic} />
            <rect x={-W / 2 + 7} y={H / 2 - 21} width={Math.min(W - 6, 58) - 8} height={14} rx={5} fill={MAT.water} />
          </g>
        ) : (
          <g>
            <rect x={W / 2 - 25} y={H / 2 - 25} width={22} height={22} fill={MAT.water} stroke="rgba(120,150,170,.6)" strokeWidth={0.8} />
            <circle cx={W / 2 - 14} cy={H / 2 - 14} r={1.6} fill="#8aa0ad" />
          </g>
        )}
      </>
    ),
    label: [0, tub ? -2 : 4],
  };
}

function study(W: number, H: number): Furnished {
  return {
    flat: null,
    items: (
      <>
        <rect x={-W * 0.3} y={-H / 2 + 3} width={W * 0.6} height={12} rx={1} fill={MAT.woodLight} />
        <rect x={-9} y={-H / 2 + 5} width={18} height={2.5} fill={MAT.dark} />
        <circle cx={0} cy={-H / 2 + 22} r={6.5} fill={MAT.fabricDark} />
        {W > 60 && <rect x={W / 2 - 11} y={-H / 2 + 4} width={8} height={H - 8} fill={MAT.wood} />}
      </>
    ),
    label: [0, H / 2 - 9],
  };
}

function foyer(W: number, H: number): Furnished {
  return {
    flat: null,
    items: (
      <>
        <rect x={-W / 2 + 4} y={-H / 2 + 4} width={Math.min(30, W - 30)} height={8} rx={1} fill={MAT.woodLight} />
        {plant(W / 2 - 10, -H / 2 + 10, 6)}
      </>
    ),
    label: null,
  };
}

function outdoor(W: number, H: number): Furnished {
  const big = H > 40;
  return {
    flat: null,
    items: (
      <>
        <rect x={-W / 2 + 3} y={-H / 2 + 3} width={9} height={H - 6} rx={1.5} fill={MAT.pot} />
        <circle cx={-W / 2 + 7.5} cy={-H / 2 + 9} r={4} fill={MAT.leaf} />
        <circle cx={-W / 2 + 7.5} cy={H / 2 - 9} r={4} fill={MAT.leafLight} />
        <rect x={W / 2 - 12} y={-H / 2 + 3} width={9} height={H - 6} rx={1.5} fill={MAT.pot} />
        <circle cx={W / 2 - 7.5} cy={0} r={4} fill={MAT.leafLight} />
        <rect x={-15} y={-6} width={11} height={12} rx={2.5} fill={MAT.linen} />
        <rect x={4} y={-6} width={11} height={12} rx={2.5} fill={MAT.linen} />
        {big && (
          <>
            <rect x={-W / 4 - 8} y={-H / 2 + 6} width={16} height={28} rx={3} fill={MAT.linen} />
            <rect x={W / 4 - 8} y={-H / 2 + 6} width={16} height={28} rx={3} fill={MAT.linen} />
          </>
        )}
      </>
    ),
    label: null,
  };
}

/** Furniture for a room, already turned and placed. */
export function furnish(room: PlanRoom, u: PlanUnit): Furnished & { transform: string; at: (p: [number, number]) => [number, number] } {
  const facades = roomFacades(room, u);
  let back: Side = 'top';
  if (room.kind === 'outdoor') {
    // The side that touches the slab.
    const r = u.rect;
    back = room.x + room.w <= r.x + 0.5 ? 'right' : room.x >= r.x + r.w - 0.5 ? 'left' : room.y + room.h <= r.y + 0.5 ? 'bottom' : 'top';
  } else if (/Study/.test(room.name)) back = facades[0] ?? 'top';
  else if (facades.length) back = OPPOSITE[facades[0]];
  else back = room.w >= room.h ? 'top' : 'left';
  const a = ANGLE[back];
  const turned = a === 90 || a === 270;
  const W = turned ? room.h : room.w;
  const H = turned ? room.w : room.h;
  const cx = room.x + room.w / 2;
  const cy = room.y + room.h / 2;
  const name = room.name;
  const f =
    room.kind === 'outdoor'
      ? outdoor(W, H)
      : room.kind === 'foyer'
        ? foyer(W, H)
        : /Bath/.test(name)
          ? bath(W, H)
          : /Kitchen/.test(name)
            ? kitchen(W, H)
            : /Study/.test(name)
              ? study(W, H)
              : /Living/.test(name)
                ? living(W, H)
                : bedroom(W, H, /Master/.test(name));
  const rad = (a * Math.PI) / 180;
  const at = ([x, y]: [number, number]): [number, number] => [cx + x * Math.cos(rad) - y * Math.sin(rad), cy + x * Math.sin(rad) + y * Math.cos(rad)];
  return { ...f, transform: `translate(${cx} ${cy}) rotate(${a})`, at };
}
