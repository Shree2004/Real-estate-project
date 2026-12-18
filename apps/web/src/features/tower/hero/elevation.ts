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

/** Height (photo y) of a level, in the middle of a face. */
function levelY(f: PreparedFace, level: number) {
  return applyHomography(f.h, 0.5, levelToV(f, level))[1];
}

/** The tower's floor number (by its first face) at a photo height. */
function floorAtHeight(faces: PreparedFace[], y: number) {
  const ref = faces[0];
  const x = applyHomography(ref.h, 0.5, 0.5)[0];
  return Math.ceil(photoToFace(ref, x, y).level);
}

/**
 * Outlines of floor n, one per face. On a face that follows the first, the band is its own
 * storey at the height of floor n's middle, so the highlight hugs that block's slabs.
 */
export function floorBands(faces: PreparedFace[], n: number): Point[][] {
  const mid = levelY(faces[0], n - 0.5);
  const out: Point[][] = [];
  for (const f of faces) {
    if (!f.follows) {
      if (n <= f.levels[0]) out.push(floorQuad(f, n));
      continue;
    }
    const x = applyHomography(f.h, 0.5, 0.5)[0];
    const j = Math.ceil(photoToFace(f, x, mid).level);
    if (j >= 1 && j <= f.levels[0]) out.push(floorQuad(f, j));
  }
  return out;
}

/** Floor under a photo point, or null when the point is off the building. */
export function floorAt(faces: PreparedFace[], x: number, y: number, floorCount: number): number | null {
  for (const f of faces) {
    const { u, level } = photoToFace(f, x, y);
    if (u < 0 || u > 1) continue;
    let n = Math.ceil(level);
    if (f.follows) {
      // This block's storey, numbered by the floor at its middle height.
      if (n < 1 || n > f.levels[0]) return null;
      n = floorAtHeight(faces, levelY(f, n - 0.5));
    } else if (level <= 0) return null;
    return n >= 1 && n <= floorCount ? n : null;
  }
  return null;
}

/** Is the photo point inside the polygon (even–odd rule)? */
export function insidePolygon(poly: Point[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonPoints(pts: Point[]) {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}
