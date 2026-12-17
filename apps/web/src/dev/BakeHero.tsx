import { useEffect, useState } from 'react';
import { aravaliCrest, type Point } from '@re/shared';
import { applyHomography, photoToFace, prepareFaces } from '../features/tower/hero/elevation';

/**
 * Dev-only bake page (/dev/bake-hero). Turns the raw hero photo into depth layers:
 *   sky.webp      sky with the building and foreground painted out, extended sideways
 *   building.webp building cut-out (RGBA), foreground holes filled
 *   fg.webp       trees, lamp posts and street furniture (RGBA), extended sideways
 *   windows.webp  night emissive map: lit windows on black (blend with "screen")
 *   manifest.json layer placement in frame units (1 = frame width)
 * Source: apps/web/.asset-src/hero/hero_c_orig.jpg (git-ignored).
 */

const SRC = '/__bake/src/hero/hero_c_orig.jpg';
const S = 2880; // baked frame size
const SKY_S = 2048; // the sky is soft, so it is baked smaller
const MARGIN = 0.75; // sideways extension on each side, in frame widths
const tower = aravaliCrest.towers[0];
const el = tower.elevation;
const K = S / el.width;
const FLOORS = tower.floors.length;

// ---------- measured street furniture (photo px) ----------
type Stroke = { pts: Point[]; width: number };
const POLES: Stroke[] = [
  { pts: [[3112, 3966], [3285, 3992]], width: 40 }, // lamp A head
  { pts: [[3285, 3998], [3600, 4040], [3838, 4090], [3950, 4128], [4018, 4183], [4061, 4257], [4083, 4332], [4092, 4418], [4105, 5000], [4122, 5520], [4125, 5776]], width: 19 },
  { pts: [[3288, 5122], [3700, 5150], [4160, 5178]], width: 16 }, // signal arm
  { pts: [[4160, 5178], [4259, 5222], [4333, 5320], [4370, 5444], [4382, 5776]], width: 36 },
  { pts: [[3004, 5129], [2960, 5180], [2920, 5240], [2905, 5283], [2900, 5400], [2899, 5776]], width: 15 },
  { pts: [[3257, 5073], [3449, 5036]], width: 10 },
  { pts: [[1042, 5286], [1088, 5288]], width: 16 }, // lamp C head
  { pts: [[1088, 5288], [1323, 5315], [1486, 5360], [1541, 5424], [1562, 5496], [1568, 5776]], width: 11 },
  { pts: [[344, 5442], [598, 5478]], width: 10 },
];
/** Dark objects keyed out of a rectangle: signal head, utility box. */
const DARK_RECTS: [number, number, number, number][] = [
  [2990, 5055, 305, 125],
  [3890, 5500, 280, 276],
];
/** Top of the tree canopy in front of the building (photo px). */
const TREE_LINE: Point[] = [
  [1381, 4500], [1500, 4680], [1650, 4740], [1800, 4910], [1950, 5260], [2100, 5360], [2450, 5280],
  [2750, 5220], [2950, 5210], [3090, 4920], [3180, 4820], [3360, 4750], [3470, 4590], [3700, 4600], [3880, 4610],
];
export const LAMPS: Point[] = [
  [3200, 3985],
  [1065, 5287],
  [3445, 5038],
];
/** Retouching: [x, y, w, h, dx, dy] copies (x+dx, y+dy) over (x, y). */
const PATCHES: [number, number, number, number, number, number][] = [
  [2555, 2185, 140, 140, 0, -410], // painted block number
  [2075, 5510, 220, 135, -250, 0], // street name sign
  [2135, 5600, 60, 176, -250, 0], // its post
  [3835, 5490, 70, 55, -80, 0], // small road sign
];

// ---------- small helpers ----------
const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!;
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const lum = (d: Uint8ClampedArray, i: number) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
function hash(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function lineY(pts: Point[], x: number) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return pts[pts.length - 1][1];
}

/** Separable max (dilate) or min (erode) filter on a 0..1 mask. */
function morph(m: Float32Array, w: number, h: number, r: number, max: boolean) {
  const tmp = new Float32Array(m.length);
  const out = new Float32Array(m.length);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = m[y * w + x];
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = pick(v, m[y * w + k]);
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = pick(v, tmp[k * w + x]);
      out[y * w + x] = v;
    }
  return out;
}

/** Push–pull hole filling: pixels with weight < 1 get colour pulled from coarser levels. */
function pushPull(rgb: Float32Array, w: number, h: number, wt: Float32Array) {
  type Level = { w: number; h: number; c: Float32Array; a: Float32Array };
  let cur: Level = { w, h, c: new Float32Array(w * h * 3), a: Float32Array.from(wt) };
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) cur.c[i * 3 + k] = rgb[i * 3 + k] * wt[i];
  const levels: Level[] = [cur];
  while (cur.w > 1 || cur.h > 1) {
    const nw = Math.max(1, Math.ceil(cur.w / 2));
    const nh = Math.max(1, Math.ceil(cur.h / 2));
    const n: Level = { w: nw, h: nh, c: new Float32Array(nw * nh * 3), a: new Float32Array(nw * nh) };
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        let cnt = 0;
        let a = 0;
        const c = [0, 0, 0];
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const sx = x * 2 + dx;
            const sy = y * 2 + dy;
            if (sx >= cur.w || sy >= cur.h) continue;
            const j = sy * cur.w + sx;
            cnt++;
            a += cur.a[j];
            for (let k = 0; k < 3; k++) c[k] += cur.c[j * 3 + k];
          }
        const i = y * nw + x;
        n.a[i] = a / cnt;
        for (let k = 0; k < 3; k++) n.c[i * 3 + k] = c[k] / cnt;
      }
    levels.push(n);
    cur = n;
  }
  // Pull: coarse → fine.
  let col = new Float32Array(3);
  {
    const top = levels[levels.length - 1];
    for (let k = 0; k < 3; k++) col[k] = top.a[0] > 0 ? top.c[k] / top.a[0] : 128;
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l];
    const U = levels[l + 1];
    const next = new Float32Array(L.w * L.h * 3);
    for (let y = 0; y < L.h; y++) {
      const fy = Math.min(U.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(U.h - 1, y0 + 1);
      const ty = fy - y0;
      for (let x = 0; x < L.w; x++) {
        const fx = Math.min(U.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(U.w - 1, x0 + 1);
        const tx = fx - x0;
        const i = y * L.w + x;
        const a = l === 0 ? L.a[i] : Math.min(1, L.a[i] * 1.5);
        for (let k = 0; k < 3; k++) {
          const coarse =
            (col[(y0 * U.w + x0) * 3 + k] * (1 - tx) + col[(y0 * U.w + x1) * 3 + k] * tx) * (1 - ty) +
            (col[(y1 * U.w + x0) * 3 + k] * (1 - tx) + col[(y1 * U.w + x1) * 3 + k] * tx) * ty;
          const known = L.a[i] > 0 ? L.c[i * 3 + k] / L.a[i] : coarse;
          next[i * 3 + k] = a * known + (1 - a) * coarse;
        }
      }
    }
    col = next;
  }
  rgb.set(col);
}

/** Copy a feathered patch from (x+dx, y+dy) onto (x, y). */
function patch(g: CanvasRenderingContext2D, src: HTMLCanvasElement, [x, y, w, h, dx, dy]: number[], feather = 18) {
  const f = feather;
  const p = canvas(w + 2 * f, h + 2 * f);
  const pg = ctx2d(p);
  pg.drawImage(src, x + dx - f, y + dy - f, w + 2 * f, h + 2 * f, 0, 0, w + 2 * f, h + 2 * f);
  const m = canvas(w + 2 * f, h + 2 * f);
  const mg = ctx2d(m);
  mg.filter = `blur(${f / 2}px)`;
  mg.fillStyle = '#fff';
  mg.fillRect(f, f, w, h);
  pg.globalCompositeOperation = 'destination-in';
  pg.drawImage(m, 0, 0);
  g.drawImage(p, x - f, y - f);
}

/** Paint a polygon/strokes mask (photo px → frame px) and return its alpha 0..1. */
function drawMask(w: number, h: number, scale: number, oy: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = canvas(w, h);
  const g = ctx2d(c);
  g.setTransform(scale, 0, 0, scale, 0, -oy);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  paint(g);
  const d = g.getImageData(0, 0, w, h).data;
  const m = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = d[i * 4 + 3] / 255;
  return m;
}

/** Canvas with an image extended on both sides by a stretched mirror of its edge strips, blurring with distance. */
function extend(src: HTMLCanvasElement, leftStrip: number, rightStrip: number, margin: number, maxBlur: number) {
  const w = src.width;
  const h = src.height;
  const mw = Math.round(w * margin);
  const out = canvas(w + 2 * mw, h);
  const g = ctx2d(out);
  g.drawImage(src, mw, 0);
  // One mirrored copy of the edge strip, stretched to fill the margin (no visible repeats).
  const side = (fromRight: boolean) => {
    const strip = Math.round(w * (fromRight ? rightStrip : leftStrip));
    const ext = canvas(mw, h);
    const eg = ctx2d(ext);
    eg.translate(mw, 0);
    eg.scale(-1, 1);
    eg.drawImage(src, fromRight ? w - strip : 0, 0, strip, h, 0, 0, mw, h);
    return ext;
  };
  const blurred = (ext: HTMLCanvasElement, fromRight: boolean) => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxBlur);
    const pad = Math.ceil(maxBlur * 2.5);
    const versions = steps.map((r) => {
      const c = canvas(ext.width + 2 * pad, ext.height + 2 * pad);
      const cg = ctx2d(c);
      // Edge-stretch padding so the blur doesn't pull in transparency.
      cg.drawImage(ext, pad, pad);
      cg.drawImage(ext, 0, 0, ext.width, 1, pad, 0, ext.width, pad);
      cg.drawImage(ext, 0, ext.height - 1, ext.width, 1, pad, ext.height + pad, ext.width, pad);
      cg.drawImage(c, pad, 0, 1, c.height, 0, 0, pad, c.height);
      cg.drawImage(c, c.width - pad - 1, 0, 1, c.height, c.width - pad, 0, pad, c.height);
      const b = canvas(ext.width, ext.height);
      const bg = ctx2d(b);
      if (r > 0) bg.filter = `blur(${r}px)`;
      bg.drawImage(c, -pad, -pad);
      return bg.getImageData(0, 0, ext.width, ext.height).data;
    });
    const res = new ImageData(ext.width, ext.height);
    for (let x = 0; x < ext.width; x++) {
      const dist = fromRight ? x / ext.width : 1 - x / ext.width;
      const f = Math.min(0.9999, dist) * (steps.length - 1);
      const i0 = Math.floor(f);
      const t = f - i0;
      for (let y = 0; y < ext.height; y++) {
        const j = (y * ext.width + x) * 4;
        for (let k = 0; k < 4; k++) res.data[j + k] = versions[i0][j + k] * (1 - t) + versions[i0 + 1][j + k] * t;
      }
    }
    return res;
  };
  g.putImageData(blurred(side(false), false), 0, 0);
  g.putImageData(blurred(side(true), true), mw + w, 0);
  return out;
}


/** Where each face gets balconies, as [u0, u1] spans across the face. */
const BALCONY_SPANS: Record<number, [number, number][]> = {
  0: [[0.03, 0.41], [0.59, 0.97]],
  1: [[0.04, 0.96]],
  3: [[0.04, 0.96]],
};

/** Where the floor slab sits relative to the face's level grid (in storeys). */
const SLAB_OFFSET: Record<number, number> = { 0: 0.17, 1: 0, 3: 0 };

/**
 * Glass balconies drawn in perspective on each facade.
 * mode 'color' paints the building layer; 'mask' paints the slab edge in black
 * onto the night-window layer so it reads against lit rooms.
 */
function drawBalconies(g: CanvasRenderingContext2D, ox: number, oy: number, mode: 'color' | 'mask') {
  const faces = prepareFaces(el);
  const color = mode === 'color';
  g.save();
  g.globalCompositeOperation = color ? 'source-atop' : 'source-over';

  faces.forEach((f, fi) => {
    const spans = BALCONY_SPANS[fi];
    if (!spans) return;
    const [top, bottom] = f.levels;
    const at = (u: number, L: number): Point => {
      const [x, y] = applyHomography(f.h, u, (top - L) / (top - bottom));
      return [x * K - ox, y * K - oy];
    };
    const quad = (u0: number, u1: number, La: number, Lb: number) => {
      const pts = [at(u0, Lb), at(u1, Lb), at(u1, La), at(u0, La)];
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
      g.closePath();
    };
    const vgrad = (u: number, La: number, Lb: number, stops: [number, string][]) => {
      const [x0, y0] = at(u, La);
      const [x1, y1] = at(u, Lb);
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      for (const [t, c] of stops) gr.addColorStop(t, c);
      return gr;
    };

    for (let n = bottom + 1; n <= Math.min(top, FLOORS); n++) {
      const slab = n - 1 + (SLAB_OFFSET[fi] ?? 0); // floor level of storey n
      spans.forEach(([u0, u1]) => {
        const um = (u0 + u1) / 2;

        if (color) {
          // Shadow the slab casts on the wall below.
          quad(u0, u1, slab - 0.3, slab);
          g.fillStyle = vgrad(um, slab, slab - 0.3, [
            [0, 'rgba(38,32,28,0.38)'],
            [1, 'rgba(38,32,28,0)'],
          ]);
          g.fill();
        }

        if (!color) {
          quad(u0, u1, slab - 0.07, slab);
          g.fillStyle = '#000';
          g.fill();
          return;
        }

        // Glass balustrade.
        quad(u0, u1, slab, slab + 0.36);
        g.fillStyle = vgrad(um, slab, slab + 0.36, [
          [0, 'rgba(150,186,198,0.34)'],
          [1, 'rgba(196,220,228,0.12)'],
        ]);
        g.fill();
        // Posts and handrail.
        const posts = Math.max(2, Math.round((u1 - u0) * f.bays * 2));
        for (let k = 0; k <= posts; k++) {
          const u = u0 + ((u1 - u0) * k) / posts;
          quad(u - 0.0025, u + 0.0025, slab, slab + 0.36);
          g.fillStyle = 'rgba(214,208,200,0.75)';
          g.fill();
        }
        quad(u0, u1, slab + 0.345, slab + 0.375);
        g.fillStyle = 'rgba(236,232,226,0.95)';
        g.fill();
        // Slab edge, a little thicker than a floor line so it reads as a projecting balcony.
        quad(u0 - 0.004, u1 + 0.004, slab - 0.075, slab);
        g.fillStyle = vgrad(um, slab, slab - 0.075, [
          [0, '#f6f3ee'],
          [0.75, '#e2ddd4'],
          [1, '#b9b2a8'],
        ]);
        g.fill();
      });
    }
  });
  g.restore();
}

async function save(name: string, c: HTMLCanvasElement, q = 0.86) {
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/webp', q));
  const res = await fetch(`/__bake/save?file=${name}`, { method: 'POST', body: blob });
  if (!res.ok) throw new Error(`save ${name}: ${res.status}`);
  return blob.size;
}

async function bake(log: (s: string) => void) {
  const img = new Image();
  img.src = SRC;
  await img.decode();

  // 1. Retouch at full resolution, then scale to the frame.
  const full = canvas(el.width, el.height);
  const fg0 = ctx2d(full);
  fg0.drawImage(img, 0, 0);
  for (const p of PATCHES) patch(fg0, full, p);
  const frame = canvas(S, S);
  const fr = ctx2d(frame);
  fr.imageSmoothingQuality = 'high';
  fr.drawImage(full, 0, 0, S, S);
  const px = fr.getImageData(0, 0, S, S).data;
  log('retouched and scaled');

  // 2. Building mask: outline plus roof clutter keyed against the sky.
  const outline = drawMask(S, S, K, 0, (g) => {
    g.beginPath();
    el.outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  });
  const blurC = canvas(S, S);
  const bgc = ctx2d(blurC);
  bgc.filter = 'blur(14px)';
  bgc.drawImage(frame, 0, 0);
  const blurPx = bgc.getImageData(0, 0, S, S).data;
  const building = Float32Array.from(outline);
  for (let x = 0; x < S; x++) {
    let top = -1;
    for (let y = 0; y < S; y++)
      if (outline[y * S + x] > 0.5) {
        top = y;
        break;
      }
    if (top < 0) continue;
    for (let y = Math.max(0, top - 60); y < top; y++) {
      const i = y * S + x;
      const diff = lum(blurPx, i * 4) - lum(px, i * 4);
      building[i] = Math.max(building[i], smooth(14, 34, diff));
    }
  }
  log('building mask');

  // 3. Foreground mask: trees keyed by colour, street furniture from measured strokes.
  const trees = new Float32Array(S * S);
  const xl = 1381 * K;
  const xr = 3872 * K;
  for (let y = Math.floor(4400 * K); y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const j = i * 4;
      const L = lum(px, j);
      const greenish = px[j + 1] - px[j + 2] > 3 && px[j + 1] >= px[j] - 6;
      let a = 0;
      if (x < xl) {
        a = smooth(150, 105, L);
      } else if (x > xr) {
        if (y > 4540 * K) a = greenish || L < 45 ? smooth(125, 80, L) : 0;
      } else if (y > (lineY(TREE_LINE, x / K) - 40) * K) {
        a = smooth(115, 70, L) * (greenish ? 1 : smooth(60, 35, L));
      }
      trees[i] = a;
    }
  }
  // Close small gaps inside the canopy.
  const closed = morph(morph(trees.map((v) => (v > 0.5 ? 1 : 0)), S, S, 2, true), S, S, 2, false);
  for (let i = 0; i < trees.length; i++) trees[i] = Math.max(trees[i], closed[i]);
  const poles = drawMask(S, S, K, 0, (g) => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const s of POLES) {
      g.lineWidth = s.width;
      g.beginPath();
      s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  });
  for (const [rx, ry, rw, rh] of DARK_RECTS) {
    for (let y = Math.floor(ry * K); y < Math.min(S, (ry + rh) * K); y++)
      for (let x = Math.floor(rx * K); x < (rx + rw) * K; x++) {
        const i = y * S + x;
        poles[i] = Math.max(poles[i], smooth(125, 80, lum(px, i * 4)));
      }
  }
  const fgAll = new Float32Array(S * S);
  for (let i = 0; i < fgAll.length; i++) fgAll[i] = Math.max(trees[i], poles[i]);
  log('foreground mask');

  // 4. Building layer: RGBA cut-out with foreground holes filled.
  const bx = Math.floor(1300 * K);
  const by = Math.floor(780 * K);
  const bw = Math.ceil(3960 * K) - bx;
  const bh = S - by;
  {
    const rgb = new Float32Array(bw * bh * 3);
    const wt = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const i = (y + by) * S + (x + bx);
        const o = y * bw + x;
        for (let k = 0; k < 3; k++) rgb[o * 3 + k] = px[i * 4 + k];
        wt[o] = building[i] > 0.5 && fgAll[i] < 0.3 ? 1 : 0;
      }
    pushPull(rgb, bw, bh, wt);
    const c = canvas(bw, bh);
    const g = ctx2d(c);
    const out = g.createImageData(bw, bh);
    for (let o = 0; o < bw * bh; o++) {
      const y = Math.floor(o / bw);
      const x = o % bw;
      const i = (y + by) * S + (x + bx);
      for (let k = 0; k < 3; k++) out.data[o * 4 + k] = rgb[o * 3 + k];
      out.data[o * 4 + 3] = building[i] * 255;
    }
    g.putImageData(out, 0, 0);
    drawBalconies(g, bx, by, 'color');
    log(`building.webp ${(await save('building.webp', c, 0.88)) >> 10} KB`);
  }

  // 5. Night windows: dark glass inside each face, lit per floor and bay.
  {
    const faces = prepareFaces(el);
    const wallC = canvas(S, S);
    const wg = ctx2d(wallC);
    wg.filter = 'blur(40px)';
    wg.drawImage(frame, 0, 0);
    const wall = wg.getImageData(0, 0, S, S).data;
    const c = canvas(bw, bh);
    const g = ctx2d(c);
    const out = g.createImageData(bw, bh);
    const warm = [
      [255, 196, 128],
      [255, 212, 160],
      [255, 226, 190],
      [255, 184, 112],
      [236, 238, 255],
      [170, 196, 255],
    ];
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const o = y * bw + x;
        out.data[o * 4 + 3] = 255;
        const i = (y + by) * S + (x + bx);
        if (outline[i] < 0.5 || fgAll[i] > 0.6) continue;
        const L = lum(px, i * 4);
        const dark = smooth(105, 40, L) * smooth(12, 40, lum(wall, i * 4) - L);
        if (dark <= 0) continue;
        const X = (x + bx) / K;
        const Y = (y + by) / K;
        for (let fi = 0; fi < faces.length; fi++) {
          const f = faces[fi];
          const { u, level } = photoToFace(f, X, Y);
          if (u < 0 || u > 1 || level <= 0 || level > FLOORS) continue;
          if (f.bays === 0) break; // blank wall
          const floor = Math.ceil(level);
          const bay = Math.floor(u * f.bays);
          const r = hash(fi + 1, floor, bay);
          const pLit = floor >= 21 ? 0.8 : 0.52;
          if (r < pLit) {
            const r2 = hash(fi + 7, floor, bay + 31);
            const col = warm[r2 < 0.86 ? Math.floor(r2 * 4.65) : r2 < 0.95 ? 4 : 5];
            const inten = 0.55 + hash(fi + 3, floor, bay + 11) * 0.45;
            // Slightly warmer and brighter low in the window (lamps, not ceiling).
            const tv = level - floor + 1; // 0 bottom .. 1 top
            const shade = inten * dark * (0.85 + 0.25 * (1 - tv));
            for (let k = 0; k < 3; k++) out.data[o * 4 + k] = Math.min(255, col[k] * shade);
          }
          break;
        }
      }
    g.putImageData(out, 0, 0);
    drawBalconies(g, bx, by, 'mask');
    log(`windows.webp ${(await save('windows.webp', c, 0.82)) >> 10} KB`);
  }

  // 6. Foreground layer: rows from the highest lamp down, extended sideways.
  const fy = Math.floor(3920 * K);
  const fh = S - fy;
  const fgLayer = (alpha: Float32Array) => {
    const rgb = new Float32Array(S * fh * 3);
    const wt = new Float32Array(S * fh);
    for (let o = 0; o < S * fh; o++) {
      const i = o + fy * S;
      for (let k = 0; k < 3; k++) rgb[o * 3 + k] = px[i * 4 + k];
      wt[o] = alpha[i] > 0.5 ? 1 : 0;
    }
    pushPull(rgb, S, fh, wt); // colour under transparent pixels, so edges don't halo
    const c = canvas(S, fh);
    const g = ctx2d(c);
    const out = g.createImageData(S, fh);
    for (let o = 0; o < S * fh; o++) {
      const i = o + fy * S;
      const a = alpha[i];
      for (let k = 0; k < 3; k++) out.data[o * 4 + k] = a > 0.5 ? px[i * 4 + k] : rgb[o * 3 + k];
      out.data[o * 4 + 3] = a * 255;
    }
    g.putImageData(out, 0, 0);
    return c;
  };
  {
    const centre = fgLayer(fgAll);
    const treesOnly = fgLayer(trees);
    const wide = extend(treesOnly, 0.22, 0.3, MARGIN, 22);
    ctx2d(wide).clearRect(Math.round(S * MARGIN), 0, S, fh);
    ctx2d(wide).drawImage(centre, Math.round(S * MARGIN), 0);
    log(`fg.webp ${(await save('fg.webp', wide, 0.86)) >> 10} KB`);
  }

  // 7. Sky plate: everything nearer painted out, at sky resolution, extended sideways.
  {
    const ks = SKY_S / S;
    const sc = canvas(SKY_S, SKY_S);
    const sg = ctx2d(sc);
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(frame, 0, 0, SKY_S, SKY_S);
    const sp = sg.getImageData(0, 0, SKY_S, SKY_S);
    const holeHi = new Float32Array(S * S);
    const bD = morph(building, S, S, 16, true);
    const fD = morph(fgAll, S, S, 1, true);
    // Antenna tips and birds above the roof: dark against the blurred sky. They must
    // go from the sky plate, or they float in the air over a shorter tower.
    const specks = new Float32Array(S * S);
    for (let x = 0; x < S; x++) {
      let top = -1;
      for (let y = 0; y < S; y++)
        if (outline[y * S + x] > 0.5) {
          top = y;
          break;
        }
      if (top < 0) continue;
      // Above the roof, and in the sky gaps between the wings just below it.
      for (let y = Math.max(0, top - 260); y < Math.min(S, top + 500); y++) {
        const i = y * S + x;
        if (outline[i] > 0.5) continue;
        specks[i] = smooth(8, 20, lum(blurPx, i * 4) - lum(px, i * 4));
      }
    }
    const sD = morph(specks, S, S, 8, true);
    for (let i = 0; i < holeHi.length; i++) holeHi[i] = Math.max(bD[i], fD[i], sD[i]);
    const rgb = new Float32Array(SKY_S * SKY_S * 3);
    const wt = new Float32Array(SKY_S * SKY_S);
    for (let y = 0; y < SKY_S; y++)
      for (let x = 0; x < SKY_S; x++) {
        const o = y * SKY_S + x;
        const hi = Math.min(S - 1, Math.floor(y / ks)) * S + Math.min(S - 1, Math.floor(x / ks));
        for (let k = 0; k < 3; k++) rgb[o * 3 + k] = sp.data[o * 4 + k];
        wt[o] = holeHi[hi] < 0.25 ? 1 : 0;
      }
    pushPull(rgb, SKY_S, SKY_S, wt);
    for (let o = 0; o < SKY_S * SKY_S; o++) for (let k = 0; k < 3; k++) sp.data[o * 4 + k] = rgb[o * 3 + k];
    sg.putImageData(sp, 0, 0);
    const wide = extend(sc, 0.22, 0.3, MARGIN, 16);
    log(`sky.webp ${(await save('sky.webp', wide, 0.85)) >> 10} KB`);
  }

  // 8. Manifest (frame units: 1 = frame width).
  const manifest = {
    frame: S,
    margin: MARGIN,
    sky: { file: 'sky.webp', x: -MARGIN, y: 0, w: 1 + 2 * MARGIN, h: 1 },
    building: { file: 'building.webp', x: bx / S, y: by / S, w: bw / S, h: bh / S },
    windows: { file: 'windows.webp', x: bx / S, y: by / S, w: bw / S, h: bh / S },
    fg: { file: 'fg.webp', x: -MARGIN, y: fy / S, w: 1 + 2 * MARGIN, h: fh / S },
    lamps: LAMPS.map(([x, y]) => [x / el.width, y / el.height]),
  };
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  await fetch('/__bake/save?file=manifest.json', { method: 'POST', body: blob });
  log('manifest.json — done');
}

let started = false; // StrictMode runs effects twice in dev; bake once.

export default function BakeHero() {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    if (started) return;
    started = true;
    const log = (s: string) => setLines((l) => [...l, `${new Date().toLocaleTimeString()}  ${s}`]);
    bake(log).catch((e) => log(`ERROR ${e instanceof Error ? e.stack : e}`));
  }, []);
  return (
    <pre id="bake-log" className="p-6 text-xs text-mist-300">
      {['Baking hero layers…', ...lines].join('\n')}
    </pre>
  );
}
