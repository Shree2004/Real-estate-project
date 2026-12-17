import type { FacadeFace, Point, TowerElevation } from '@re/shared';

/**
 * 2D geometry for a calibrated tower photo.
 * Each facade face is a plane, so a homography maps face coordinates
 * (u across the face 0..1, v down the face 0..1) to photo pixels exactly,
 * perspective included.
 */

export type Homography = number[]; // 3×3, row-major, h[8] = 1

/** Homography taking the four src points to the four dst points. */
export function solveHomography(src: Point[], dst: Point[]): Homography {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [X, Y] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]);
    b.push(Y);
  }
  // Gauss–Jordan with partial pivoting.
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

export function applyHomography(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

export function invertHomography(h: Homography): Homography {
  const [a, b, c, d, e, f, g, k, i] = h;
  const A = e * i - f * k;
  const B = -(d * i - f * g);
  const C = d * k - e * g;
  const det = a * A + b * B + c * C;
  const inv = [A, -(b * i - c * k), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * k - b * g), a * e - b * d];
  const s = inv[8] / det;
  return inv.map((v) => v / det / s);
}

const UNIT: Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

export interface PreparedFace extends FacadeFace {
  h: Homography;
  inv: Homography;
}

export function prepareFaces(el: TowerElevation): PreparedFace[] {
  return el.faces.map((f) => {
    const h = solveHomography(UNIT, f.quad);
    return { ...f, h, inv: invertHomography(h) };
  });
}

/** v (0 = quad top, 1 = quad bottom) for a floor level on a face. */
function levelToV(f: FacadeFace, level: number) {
  const [top, bottom] = f.levels;
  return (level - top) / (bottom - top);
}

/** Outline of floor n on one face, photo pixels (clockwise). */
export function floorQuad(f: PreparedFace, n: number): Point[] {
  const vTop = levelToV(f, n);
  const vBottom = levelToV(f, n - 1);
  return [
    applyHomography(f.h, 0, vTop),
    applyHomography(f.h, 1, vTop),
    applyHomography(f.h, 1, vBottom),
    applyHomography(f.h, 0, vBottom),
  ];
}

/** Face coordinates of a photo point: u across, level up. */
export function photoToFace(f: PreparedFace, x: number, y: number) {
  const [u, v] = applyHomography(f.inv, x, y);
  const [top, bottom] = f.levels;
  return { u, level: top + v * (bottom - top) };
}

/** Floor under a photo point, or null when the point is off the building. */
export function floorAt(faces: PreparedFace[], x: number, y: number, floorCount: number): number | null {
  for (const f of faces) {
    const { u, level } = photoToFace(f, x, y);
    if (u < 0 || u > 1) continue;
    if (level <= 0 || level > floorCount) return null;
    return Math.ceil(level);
  }
  return null;
}

export function polygonPoints(pts: Point[]) {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}
