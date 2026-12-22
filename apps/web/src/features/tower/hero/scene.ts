import type { Point, TimeOfDay } from '@re/shared';

/**
 * The towers as solid shapes, and the camera that looks at them.
 *
 * tools/render/tower.py builds both towers in Blender and writes their shapes and the camera it
 * rendered them with (towers.json). Distances are metres. World axes are the render's: x right,
 * y away from the camera, z up from the ground; each tower also has its own axes, u along its
 * front, v into the building. "Frame" px are the source render's (1122 px square).
 */

/** u0, u1, v0, v1, z0, z1, first floor (0 = the ground), and how many floors repeat it. */
type Shape = [number, number, number, number, number, number, number, number];

/** Plants: a picture on an upright plane parallel to the front. */
export interface Card {
  v: number;
  /** Left, top, right, bottom, frame px. */
  crop: [number, number, number, number];
}

export interface TowerSolid {
  /** Where the front block's left corner stands (x, y). */
  at: [number, number];
  floors: number;
  /** Right end of the building, left end, the left block's setback and back, the front block's end (u or v). */
  width: number;
  left: number;
  setback: number;
  back: number;
  front: number;
  /** The right block is a little lower. */
  rightFloors: number;
  top: number;
  crop: [number, number, number, number];
  shapes: Shape[];
  cards: Record<string, Card>;
}

export interface Estate {
  camera: { focal: number; cx: number; horizon: number; eye: number; frame: number };
  /** How far the fronts are turned from the camera, radians. */
  theta: number;
  storey: number;
  towers: Record<string, TowerSolid>;
}

export type Vec3 = [number, number, number];

/**
 * A view: where the camera is, and how its picture falls on the stage. Verticals always stay
 * vertical (the camera never tilts); looking up or aside is a shift of the lens.
 */
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Stage px per frame px. */
  m: number;
  /** Where straight ahead falls on the stage, px. */
  px: number;
  py: number;
}

export const TIMES: TimeOfDay[] = ['day', 'sunset', 'night'];
/** The right block's face stands this far behind the front one (tower.py: vR). */
const RIGHT_V = 1.1;

export function toWorld(e: Estate, t: TowerSolid, u: number, v: number, z: number): Vec3 {
  const c = Math.cos(e.theta);
  const s = Math.sin(e.theta);
  return [t.at[0] + u * c - v * s, t.at[1] + u * s + v * c, z];
}

export function project(e: Estate, p: Pose, [x, y, z]: Vec3): Point {
  const k = (p.m * e.camera.focal) / (y - p.y);
  return [p.px + k * (x - p.x), p.py - k * (z - p.z)];
}

/** World → clip space for a stage of w × h px, column-major. */
export function viewProjection(e: Estate, p: Pose, w: number, h: number, out = new Float32Array(16)) {
  const near = 20;
  const far = 420;
  const a = (2 * p.m * e.camera.focal) / w;
  const b = (2 * p.px) / w - 1;
  const c = (2 * p.m * e.camera.focal) / h;
  const d = 1 - (2 * p.py) / h;
  const A = (far + near) / (far - near);
  const B = (-2 * far * near) / (far - near);
  out.set([a, 0, 0, 0, b, d, A, 1, 0, c, 0, 0, -a * p.x - b * p.y, -c * p.z - d * p.y, B - A * p.y, -p.y]);
  return out;
}

/** The camera the towers were rendered with, on a stage that shows just this crop at `scale`. */
export function renderPose(e: Estate, crop: TowerSolid['crop'], scale: number): Pose {
  return { x: 0, y: 0, z: e.camera.eye, m: scale, px: (e.camera.cx - crop[0]) * scale, py: (e.camera.horizon - crop[1]) * scale };
}

/** A tower's extent in the render, as fractions of the frame. */
export function extent(e: Estate, id: string) {
  const t = e.towers[id];
  const pose = renderPose(e, [0, 0, 0, 0], 1 / e.camera.frame);
  const left = project(e, pose, toWorld(e, t, t.left, t.back, 0))[0];
  const right = project(e, pose, toWorld(e, t, t.width, RIGHT_V, 0))[0];
  const roof = project(e, pose, toWorld(e, t, 0, 0, t.top))[1];
  return { left, right, roof, width: right - left, centre: (left + right) / 2 };
}

/** The middle of a floor, on the front (what the view leans in on and flies to). */
export const floorCentre = (e: Estate, t: TowerSolid, n: number) => toWorld(e, t, (t.width + t.left) / 2, 0, (n - 0.5) * e.storey);
/** The right end of a floor, where its card is tied on. */
export const floorEnd = (e: Estate, t: TowerSolid, n: number) =>
  n > t.rightFloors ? toWorld(e, t, t.front, 0, (n - 0.5) * e.storey) : toWorld(e, t, t.width, RIGHT_V, (n - 0.5) * e.storey);

/** What a stage point is on: a floor (n), the building elsewhere (0), or not this tower (null). */
export function pick(e: Estate, id: string, p: Pose, [sx, sy]: Point): number | null {
  const t = e.towers[id];
  const c = Math.cos(e.theta);
  const s = Math.sin(e.theta);
  const k = p.m * e.camera.focal;
  // The sight line, in the tower's own axes.
  const dx = (sx - p.px) / k;
  const dz = (p.py - sy) / k;
  const ox = p.x - t.at[0];
  const oy = p.y - t.at[1];
  const ou = ox * c + oy * s;
  const ov = -ox * s + oy * c;
  const du = dx * c + s;
  const dv = -dx * s + c;
  // The faces you can see: [axis, at, from, to, floors].
  const faces: ['u' | 'v', number, number, number, number][] = [
    ['v', 0, 0, t.front, t.floors],
    ['u', 0, 0, t.setback, t.floors],
    ['v', t.setback, t.left, 0, t.floors],
    ['u', t.left, t.setback, t.back, t.floors],
    ['v', RIGHT_V, t.front, t.width, t.rightFloors],
  ];
  let best = Infinity;
  let hit: number | null = null;
  for (const [axis, at, from, to, floors] of faces) {
    const r = axis === 'v' ? (at - ov) / dv : (at - ou) / du;
    if (!(r > 0) || r >= best) continue;
    const along = axis === 'v' ? ou + r * du : ov + r * dv;
    if (along < from || along > to) continue;
    const z = p.z + r * dz;
    const n = Math.floor(z / e.storey) + 1;
    const crown = axis === 'v' ? at === 0 : at === 0;
    const top = crown ? t.top : floors * e.storey + 1.5;
    if (z < 0 || z > top) continue;
    best = r;
    hit = n <= floors ? n : 0;
  }
  return hit;
}

/** The solid shapes as triangles: position (x, y, z) and facing (x, y, z) per corner. */
export function buildMesh(e: Estate, t: TowerSolid) {
  const c = Math.cos(e.theta);
  const s = Math.sin(e.theta);
  const pos: number[] = [];
  const solid: number[] = [];
  const thin: number[] = [];
  const quad = (into: number[], n: Vec3, a: Vec3, b: Vec3, d: Vec3, f: Vec3) => {
    const i = pos.length / 6;
    const nx = n[0] * c - n[1] * s;
    const ny = n[0] * s + n[1] * c;
    for (const q of [a, b, d, f]) {
      const [x, y, z] = toWorld(e, t, q[0], q[1], q[2]);
      pos.push(x, y, z, nx, ny, n[2]);
    }
    into.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (const [u0, u1, v0, v1, za, zb, from, count] of t.shapes) {
    // Panes of glass are single faces; they hide nothing from the render's camera.
    const paneV = v1 - v0 < 0.04;
    const paneU = u1 - u0 < 0.04;
    const into = paneV || paneU ? thin : solid;
    for (let k = 0; k < count; k++) {
      const z0 = za + (from + k) * e.storey;
      const z1 = zb + (from + k) * e.storey;
      if (!paneU) quad(into, [0, -1, 0], [u0, v0, z0], [u1, v0, z0], [u1, v0, z1], [u0, v0, z1]);
      if (!paneV) quad(into, [-1, 0, 0], [u0, v1, z0], [u0, v0, z0], [u0, v0, z1], [u0, v1, z1]);
      if (paneU || paneV) continue;
      quad(into, [0, 0, 1], [u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]);
      quad(into, [0, 0, -1], [u0, v1, z0], [u1, v1, z0], [u1, v0, z0], [u0, v0, z0]);
    }
  }
  return { data: new Float32Array(pos), index: new Uint32Array([...solid, ...thin]), solid: solid.length };
}

/** A plant picture's plane: the part of it the render's camera saw inside the crop. */
export function cardCorners(e: Estate, t: TowerSolid, card: Card): Vec3[] {
  const c = Math.cos(e.theta);
  const s = Math.sin(e.theta);
  const { focal, cx, horizon, eye } = e.camera;
  const at = (x: number, y: number): Vec3 => {
    const k = (x - cx) / focal;
    const u = (k * (t.at[1] + card.v * c) - t.at[0] + card.v * s) / (c - k * s);
    const w = toWorld(e, t, u, card.v, 0);
    return [w[0], w[1], eye - ((y - horizon) / focal) * w[1]];
  };
  const [x0, y0, x1, y1] = card.crop;
  return [at(x0, y1), at(x1, y1), at(x1, y0), at(x0, y0)];
}
