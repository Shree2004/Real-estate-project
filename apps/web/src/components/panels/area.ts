/**
 * The map of the area: an imaginary city round the site (tools/map/imagine.py makes it up), seen at
 * a slant from the air, like a model on a table. Distances are metres east (x) and south (y) of
 * the site.
 */
export interface AreaData {
  /** Lines as x, y, x, y…: motorways, main roads, secondary, tertiary, and the streets round the site. */
  roads: number[][][];
  metro: number[][];
  water: number[][];
  /** The coast, as lines. */
  shore: number[][];
  wood: number[][];
  /** Names written on the water. */
  names: { text: string; at: [number, number] }[];
  places: Record<string, { at: [number, number]; km: number; way: number[] }>;
}

export interface Camera {
  /** The point on the ground in the middle of the picture. */
  x: number;
  y: number;
  /** Pixels to a metre there. */
  k: number;
  /** Which way is up on the page, radians clockwise from north. */
  turn: number;
  /** 0 = straight down, towards π/2 = along the ground. */
  tilt: number;
}

export type Pt = [number, number];

/** How far the eye is from the middle, in picture heights; and the nearest that is still drawn, as a part of that. */
export const EYE = 1.25;
export const NEAR = 0.12;

export interface View {
  /** Page point of a place on the ground, and how large things are there (1 in the middle); null behind the eye. */
  at: (x: number, y: number) => [number, number, number] | null;
}

export function look(c: Camera, w: number, h: number): View {
  const [cos, sin, ct, st] = [Math.cos(c.turn), Math.sin(c.turn), Math.cos(c.tilt), Math.sin(c.tilt)];
  const D = (EYE * h) / c.k;
  return {
    at: (x, y) => {
      const [dx, dy] = [x - c.x, c.y - y];
      const right = dx * cos - dy * sin;
      const ahead = dx * sin + dy * cos;
      const far = D + ahead * st;
      if (far < D * NEAR) return null;
      const s = D / far;
      return [w / 2 + right * c.k * s, h / 2 - ahead * ct * c.k * s, s];
    },
  };
}

/** The view from the site towards a place: the site low in the picture, the place near its top. */
export function frame(to: Pt, w: number, h: number, tilt: number): Camera {
  const dist = Math.max(1500, Math.hypot(to[0], to[1]));
  const turn = Math.atan2(to[0], -to[1]);
  const dir: Pt = [Math.sin(turn), -Math.cos(turn)];
  let best: Camera | null = null;
  let miss = Infinity;
  for (let f = 0.12; f < 0.62; f += 0.02) {
    let [lo, hi] = [0.002, 1];
    const cam = (k: number): Camera => ({ x: dir[0] * dist * f, y: dir[1] * dist * f, k, turn, tilt });
    // As large as leaves the site at four fifths of the height.
    for (let i = 0; i < 26; i++) {
      const k = Math.sqrt(lo * hi);
      const p = look(cam(k), w, h).at(0, 0);
      if (p && p[1] < h * 0.84) lo = k;
      else hi = k;
    }
    const c = cam(lo);
    const p = look(c, w, h).at(dir[0] * dist, dir[1] * dist);
    const off = p ? Math.abs(p[1] - h * 0.36) : Infinity;
    if (off < miss) [best, miss] = [c, off];
  }
  return best!;
}

/** A line measured along its length, for drawing part of it and driving along it. */
export interface Way {
  pts: Pt[];
  /** Metres from the start to each point. */
  run: number[];
  length: number;
}

export function measure(flat: number[]): Way {
  const pts: Pt[] = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, run, length: run[run.length - 1] };
}

/** The point `m` metres along, and the index of the last corner before it. */
export function along(w: Way, m: number): [number, number, number] {
  const d = Math.min(w.length, Math.max(0, m));
  let [lo, hi] = [0, w.run.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (w.run[mid] <= d) lo = mid;
    else hi = mid;
  }
  const t = (d - w.run[lo]) / Math.max(1e-6, w.run[hi] - w.run[lo]);
  return [w.pts[lo][0] + (w.pts[hi][0] - w.pts[lo][0]) * t, w.pts[lo][1] + (w.pts[hi][1] - w.pts[lo][1]) * t, lo];
}
