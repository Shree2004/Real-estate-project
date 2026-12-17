import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as RMouseEvent,
  type PointerEvent as RPointerEvent,
} from 'react';
import { floorSummary, type EstateView, type Point, type Project, type TimeOfDay, type Tower } from '@re/shared';
import { floorAt, floorQuad, polygonPoints, prepareFaces } from './elevation';
import { FloorCard } from './FloorCard';
import { useHeroAssets, type HeroManifest, type LayerRect } from './useHeroAssets';

/**
 * The front page: a real photograph split into depth layers (sky, building,
 * foreground) that move with parallax, are graded for the time of day, and
 * let you pick a floor. Clicking a floor flies the camera into it.
 */

export interface HeroHandle {
  zoomTo: (floor: number) => void;
  /**
   * Turn the camera round the estate to another view (always forward).
   * onSwap() runs when the move ends; make that view the active one there.
   */
  turn: (toView: number, onSwap: () => void) => void;
}

interface Props {
  project: Project;
  tower: Tower;
  time: TimeOfDay;
  hovered: number | null;
  onHover: (floor: number | null) => void;
  /** Called when the fly-in has finished. */
  onEnterFloor: (floor: number) => void;
  onZoomStart?: () => void;
  /** Called when the pull-back from a floor has finished. */
  onZoomEnd?: () => void;
  /** Start zoomed into this floor and pull back out (returning from the floor screen). */
  returnFrom?: number;
  /** Phones: space kept clear above the roof for the header and controls, px. */
  mobileTop?: number;
  /** Camera angles round the estate, and the one we're at; `tower` is that view's tower. */
  views: EstateView[];
  viewIndex: number;
  /** Another tower of the estate was clicked. */
  onTowerClick?: () => void;
}

// How far each layer reacts: parallax, zoom and intro, relative to the building.
const DEPTH = {
  sky: { par: 0.25, zoom: 0.45, intro: 0.45 },
  building: { par: 1, zoom: 1, intro: 1 },
  fg: { par: 2.1, zoom: 1.85, intro: 1.8 },
} as const;
type LayerName = keyof typeof DEPTH;
/**
 * The estate as a small 3D world seen by a camera that orbits it, like walking
 * round the site: towers stand on the site plan, belts of trees on a ring round
 * them, and every piece is an upright cut-out facing the camera (2.5D). Moving
 * the camera moves everything: near trees sweep past, towers turn about each
 * other, the sky pans. Units: tower widths; plan axes x east, y north.
 */
const ORBIT = {
  /** Camera circle round the site centre. */
  radius: 4.5,
  /** Trees in front of each tower stand this share of the way from camera to tower. */
  treeShare: 0.62,
  /** More belts of trees all round the site, every `ringStep` degrees, so no tower base shows mid-orbit. */
  ring: 2.7,
  ringStep: 30,
  /** Horizon above a tower's base, share of the frame: far things sit a little higher. */
  eye: 0.07,
  /** Seconds for a quarter of the circle. */
  quarterS: 1.9,
};

type V2 = [number, number];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
const len = (a: V2) => Math.hypot(a[0], a[1]);
const rad = (d: number) => (d * Math.PI) / 180;
const onCircle = (deg: number, r = ORBIT.radius): V2 => [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))];
const wrapPi = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

interface Cam {
  pos: V2;
  fwd: V2;
  right: V2;
  /** Scale reference: the distance at which one tower width is drawn at its photo size. */
  ref: number;
}
function camera(pos: V2, target: V2, ref?: number): Cam {
  const d = sub(target, pos);
  const l = len(d);
  const fwd: V2 = [d[0] / l, d[1] / l];
  return { pos, fwd, right: [fwd[1], -fwd[0]], ref: ref ?? l };
}

/**
 * Where an upright cut-out standing at P goes on screen. It is drawn natively as
 * seen from its home camera (homeRef) at distance d0; returns its sideways move
 * in tower widths, its scale, and its depth.
 */
function viewOf(cam: Cam, P: V2, homeRef: number, d0: number) {
  const r = sub(P, cam.pos);
  const z = Math.max(dot(r, cam.fwd), 0.05);
  return { x: (dot(r, cam.right) / z) * cam.ref, s: (cam.ref * d0) / (z * homeRef), z };
}
const HAZE: Record<TimeOfDay, string> = { day: '#d3deea', evening: '#e9c4b6', night: '#1c2546' };

const ZOOM_IN_S = 1.55;
const ZOOM_OUT_S = 1.35;
const INTRO_S = 2.6;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Layout {
  vw: number;
  vh: number;
  /** Frame (square photo) size and top-left, px. */
  F: number;
  X0: number;
  Y0: number;
  mobile: boolean;
}

/** Fits the photo to the hero frame (vw × vh is the frame's own size, not the window's). */
function computeLayout(
  vw: number,
  vh: number,
  roof: number,
  bWidth: number,
  bCentre: number,
  mobileTop: number,
  /** Another tower stands behind: on phones, leave room for it on the right. */
  multi: boolean,
): Layout {
  const mobile = vw < 768;
  if (mobile) {
    // Phones: the tower sits between the header and the bottom card.
    const bottom = vh - 120;
    const F = Math.min((bottom - mobileTop) / (1 - roof), ((multi ? 0.68 : 0.9) * vw) / bWidth);
    return { vw, vh, F, X0: vw * (multi ? 0.38 : 0.5) - bCentre * F, Y0: bottom - F, mobile };
  }
  // Tower centred; roof clear of the header, photo bottom just under the viewport bottom.
  const F = Math.min((vh * 0.88) / (1 - roof), (0.56 * vw) / bWidth);
  return { vw, vh, F, X0: vw * (multi ? 0.46 : 0.5) - bCentre * F, Y0: vh - F + 14, mobile };
}

const rectStyle = (r: LayerRect, L: Layout): CSSProperties => ({
  position: 'absolute',
  left: L.X0 + r.x * L.F,
  top: L.Y0 + r.y * L.F,
  width: r.w * L.F,
  height: r.h * L.F,
});

/** Overlay restricted to a layer's own pixels (alpha mask = the layer image). */
const masked = (url: string): CSSProperties => ({
  WebkitMaskImage: `url(${url})`,
  maskImage: `url(${url})`,
  WebkitMaskSize: '100% 100%',
  maskSize: '100% 100%',
});

// CSS grades per time of day. Filter lists keep the same functions so they animate.
const GRADE: Record<TimeOfDay, Record<LayerName, string>> = {
  day: {
    sky: 'brightness(1.1) saturate(1.45) contrast(1.04) sepia(0) hue-rotate(-4deg)',
    building: 'brightness(1.07) saturate(1.18) contrast(1.04) sepia(0.06) hue-rotate(0deg)',
    fg: 'brightness(1.04) saturate(1.28) contrast(1.03) sepia(0.04) hue-rotate(0deg)',
  },
  evening: {
    sky: 'brightness(1.08) saturate(1.3) contrast(1.14) sepia(0.12) hue-rotate(-6deg)',
    building: 'brightness(1.04) saturate(1.3) contrast(1.06) sepia(0.2) hue-rotate(-8deg)',
    fg: 'brightness(0.84) saturate(1.3) contrast(1.05) sepia(0.18) hue-rotate(-8deg)',
  },
  night: {
    sky: 'brightness(0.62) saturate(1) contrast(1.15) sepia(0) hue-rotate(0deg)',
    building: 'brightness(0.52) saturate(0.85) contrast(1.08) sepia(0) hue-rotate(0deg)',
    fg: 'brightness(0.32) saturate(0.9) contrast(1.05) sepia(0) hue-rotate(0deg)',
  },
};

const fade = (on: boolean, extra?: CSSProperties): CSSProperties => ({
  opacity: on ? 1 : 0,
  transition: 'opacity 1.2s ease',
  ...extra,
});

export const HeroStage = forwardRef<HeroHandle, Props>(function HeroStage(
  { project, tower, time, hovered, onHover, onEnterFloor, onZoomStart, onZoomEnd, returnFrom, mobileTop = 84, views, viewIndex, onTowerClick },
  ref,
) {
  const el = tower.elevation;
  const { manifest } = useHeroAssets(el.assets);
  const faces = useMemo(() => prepareFaces(el), [el]);
  const floorCount = tower.floors.length;

  // Building extent in photo fractions, for framing.
  const frameInfo = useMemo(() => {
    const xs = el.outline.map((p) => p[0]);
    const ys = el.outline.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return { roof: Math.min(...ys) / el.height, width: (maxX - minX) / el.width, centre: (minX + maxX) / 2 / el.width };
  }, [el]);

  // The stage fills its parent (the rounded frame); measure that, not the window.
  const [size, setSize] = useState(() => ({ vw: window.innerWidth, vh: window.innerHeight }));
  const rootEl = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const rootRef = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    rootEl.current = node;
    if (!node) return;
    const measure = () => {
      const r = node.getBoundingClientRect();
      if (r.width && r.height) setSize((s) => (s.vw === r.width && s.vh === r.height ? s : { vw: r.width, vh: r.height }));
    };
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(node);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  /** Viewport point → stage point. */
  const local = (clientX: number, clientY: number): Point => {
    const r = rootEl.current?.getBoundingClientRect();
    return r ? [clientX - r.left, clientY - r.top] : [clientX, clientY];
  };
  const L = useMemo(
    () => computeLayout(size.vw, size.vh, frameInfo.roof, frameInfo.width, frameInfo.centre, mobileTop, project.towers.length > 1),
    [size, frameInfo, mobileTop, project.towers.length],
  );
  const layoutRef = useRef(L);
  layoutRef.current = L;
  const frameInfoRef = useRef(frameInfo);
  frameInfoRef.current = frameInfo;

  const toScreen = useCallback(
    ([x, y]: Point): Point => [L.X0 + (x / el.width) * L.F, L.Y0 + (y / el.height) * L.F],
    [L, el],
  );

  // ---------- animation state, driven by one rAF loop ----------
  const layerRefs = useRef<Record<LayerName, HTMLDivElement | null>>({ sky: null, building: null, fg: null });
  const coverRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<SVGGElement>(null);
  /** Floor card layer: above the trees and every tower, moving with the building layer. */
  const overlayRef = useRef<HTMLDivElement>(null);
  const anim = useRef({
    pointer: [0, 0] as Point,
    smoothed: [0, 0] as Point,
    intro: { t0: 0, active: false },
    zoom: null as null | { floor: number; P: Point; Z: number; from: number; to: number; t0: number; dur: number; done?: () => void },
    p: 0,
    turn: null as null | { t0: number; dur: number; from: number; to: number; sweep: number; onSwap?: () => void },
  });
  const viewIdxRef = useRef(viewIndex);
  viewIdxRef.current = viewIndex;

  // ---------- the estate in 3D ----------
  const towers = project.towers;
  const siteOf = useCallback(
    (id: string): V2 => project.towers.find((t) => t.id === id)?.site ?? [0, 0],
    [project.towers],
  );
  /** Camera at each stop, looking at its tower. */
  const stopCams = useMemo(() => views.map((v) => camera(onCircle(v.angle), siteOf(v.towerId))), [views, siteOf]);
  /** Tree belts: one in front of each stop's tower (as in the photo, so they hide its base), more round the ring. */
  const belts = useMemo(() => {
    const own = views.map((v, i) => {
      const cam = stopCams[i];
      const d0 = cam.ref * ORBIT.treeShare;
      return { id: `own-${v.id}`, P: [cam.pos[0] + cam.fwd[0] * d0, cam.pos[1] + cam.fwd[1] * d0] as V2, homeRef: cam.ref, d0, mirror: false };
    });
    const angles = Array.from({ length: 360 / ORBIT.ringStep }, (_, i) => i * ORBIT.ringStep).filter((a) =>
      views.every((v) => Math.abs(((a - v.angle + 540) % 360) - 180) > ORBIT.ringStep * 0.7),
    );
    const ring = angles.map((a, i) => {
      const cam = camera(onCircle(a), [0, 0]);
      const d0 = ORBIT.radius - ORBIT.ring;
      return { id: `ring-${a}`, P: onCircle(a, ORBIT.ring), homeRef: cam.ref, d0, mirror: i % 2 === 0 };
    });
    return [...own, ...ring];
  }, [views, stopCams]);
  const estateRef = useRef({ stopCams, belts, siteOf, views });
  estateRef.current = { stopCams, belts, siteOf, views };
  const beltRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const skyTileRefs = useRef<(HTMLDivElement | null)[]>([]);
  const groundRef = useRef<HTMLDivElement>(null);

  // One copy of the building per tower, each standing in its own place on the plot.
  const instRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const hazeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [zooming, setZooming] = useState(false);
  const [turning, setTurning] = useState(false);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  /** Band of a floor across all faces, photo px. */
  const floorBands = useCallback((n: number) => faces.map((f) => floorQuad(f, n)), [faces]);

  const zoomTarget = useCallback(
    (n: number) => {
      const lay = layoutRef.current;
      const pts = floorBands(n).flat();
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [cx, cy] = toScreen([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]);
      const widthPx = ((Math.max(...xs) - Math.min(...xs)) / el.width) * lay.F;
      const Z = Math.min(4.2, Math.max(2, (lay.vw * (lay.mobile ? 0.92 : 0.7)) / widthPx));
      return { P: [cx, cy] as Point, Z };
    },
    [floorBands, toScreen, el.width],
  );

  const startZoom = useCallback(
    (floor: number, from: number, to: number, done?: () => void) => {
      const { P, Z } = zoomTarget(floor);
      const dur = (to > from ? ZOOM_IN_S : ZOOM_OUT_S) * (reduced ? 0.4 : 1);
      anim.current.zoom = { floor, P, Z, from, to, t0: performance.now(), dur, done };
      anim.current.p = from;
    },
    [zoomTarget, reduced],
  );

  const zoomTo = useCallback(
    (floor: number) => {
      if (anim.current.zoom || !manifest) return;
      onHover(floor);
      setZooming(true);
      onZoomStart?.();
      startZoom(floor, 0, 1, () => onEnterFloor(floor));
    },
    [manifest, onHover, onZoomStart, onEnterFloor, startZoom],
  );
  const turn = useCallback(
    (to: number, onSwap: () => void) => {
      if (anim.current.zoom || anim.current.turn || !manifest || to === viewIndex) return;
      onHover(null);
      setTurning(true);
      // Always the same way round the circle (counter-clockwise on the site plan).
      const sweep = (((views[to].angle - views[viewIndex].angle) % 360) + 360) % 360 || 360;
      const dur = ORBIT.quarterS * Math.sqrt(sweep / 90) * (reduced ? 0.5 : 1);
      anim.current.turn = { t0: performance.now(), dur, from: viewIndex, to, sweep, onSwap };
    },
    [manifest, onHover, reduced, viewIndex, views],
  );
  useImperativeHandle(ref, () => ({ zoomTo, turn }), [zoomTo, turn]);

  // Intro, or pull back out of the floor we came from.
  const started = useRef(false);
  useEffect(() => {
    if (!manifest || started.current) return;
    started.current = true;
    if (returnFrom) {
      onHover(returnFrom);
      startZoom(returnFrom, 1, 0, () => {
        anim.current.zoom = null;
        setZooming(false);
        onZoomEnd?.();
      });
      setZooming(true);
    } else {
      anim.current.intro = { t0: performance.now(), active: !reduced };
    }
  }, [manifest, returnFrom, startZoom, onHover, onZoomEnd, reduced]);

  useEffect(() => {
    if (!manifest) return;
    let raf = 0;
    const tick = (now: number) => {
      const a = anim.current;
      const lay = layoutRef.current;
      const C: Point = [lay.vw / 2, lay.vh / 2];

      // Pointer parallax with a slow idle drift so the scene never feels frozen.
      const drift = reduced ? [0, 0] : [Math.sin(now / 7000) * 0.22, Math.cos(now / 9000) * 0.18];
      a.smoothed[0] += (a.pointer[0] + drift[0] - a.smoothed[0]) * 0.05;
      a.smoothed[1] += (a.pointer[1] + drift[1] - a.smoothed[1]) * 0.05;
      const amp = lay.mobile ? 4 : 10;

      // Zoom progress.
      let p = 0;
      let P: Point = C;
      let Z = 1;
      if (a.zoom) {
        const z = a.zoom;
        const t = Math.min(1, (now - z.t0) / (z.dur * 1000));
        p = z.from + (z.to - z.from) * ease(t);
        P = z.P;
        Z = z.Z;
        if (t >= 1 && z.done) {
          const done = z.done;
          z.done = undefined;
          done();
        }
      }
      a.p = p;

      // Orbit: the camera walks round the circle from one stop to the next, turning
      // its eye from one tower to the other. It holds the last pose until the page
      // has made the new view active.
      const E = estateRef.current;
      let tt = -1;
      let cam = E.stopCams[viewIdxRef.current];
      let phi = rad(E.views[viewIdxRef.current].angle);
      if (a.turn) {
        const tr = a.turn;
        const t = Math.min(1, (now - tr.t0) / (tr.dur * 1000));
        tt = t;
        const e = t * t * t * (t * (6 * t - 15) + 10);
        const from = E.stopCams[tr.from];
        const to = E.stopCams[tr.to];
        const deg = E.views[tr.from].angle + tr.sweep * e;
        phi = rad(deg);
        const look: V2 = [from.pos[0] + from.fwd[0] * from.ref, from.pos[1] + from.fwd[1] * from.ref];
        const lookTo: V2 = [to.pos[0] + to.fwd[0] * to.ref, to.pos[1] + to.fwd[1] * to.ref];
        cam = camera(onCircle(deg), [look[0] + (lookTo[0] - look[0]) * e, look[1] + (lookTo[1] - look[1]) * e], from.ref + (to.ref - from.ref) * e);
        if (t >= 1) {
          if (tr.onSwap) {
            const swap = tr.onSwap;
            tr.onSwap = undefined;
            swap();
          }
          if (viewIdxRef.current === tr.to) {
            a.turn = null;
            tt = -1;
            setTurning(false);
          }
        }
      }
      const moving = tt >= 0 ? Math.sin(Math.PI * tt) : 0;
      const fi = frameInfoRef.current;
      const tw = fi.width * lay.F;
      const ax = lay.X0 + fi.centre * lay.F;
      const ay = lay.Y0 + lay.F * 0.9;
      const yh = ay - ORBIT.eye * lay.F;
      /** Transform for a cut-out whose native base point is (bx, by). */
      const place = (x: number, sc: number, bx: number, by: number) =>
        `translate(${(ax + x * tw - bx).toFixed(1)}px,${((by - yh) * (sc - 1)).toFixed(1)}px) translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)` +
        ` scale(${sc.toFixed(4)}) translate(${(-bx).toFixed(1)}px,${(-by).toFixed(1)}px)`;
      let farthest = 0;
      towers.forEach((t) => {
        const P = E.siteOf(t.id);
        const homeIdx = E.views.findIndex((v) => v.towerId === t.id);
        const d0 = homeIdx >= 0 ? E.stopCams[homeIdx].ref : len(sub(P, onCircle(180)));
        const pr = viewOf(cam, P, d0, d0);
        farthest = Math.max(farthest, pr.z);
        const node = instRefs.current[t.id];
        if (!node) return;
        node.style.zIndex = String(Math.round(1000 - pr.z * 50));
        node.style.transform = place(pr.x, pr.s, ax, ay);
        const haze = hazeRefs.current[t.id];
        if (haze) haze.style.opacity = Math.min(0.32, Math.max(0, (1 - pr.s) * 0.45)).toFixed(3);
      });
      // Trees are drawn over the towers, so a belt that has gone behind them all fades away.
      for (const b of E.belts) {
        const node = beltRefs.current[b.id];
        if (!node) continue;
        const pr = viewOf(cam, b.P, b.homeRef, b.d0);
        const op = (1 - smooth(farthest, farthest + 0.6, pr.z)) * smooth(0.35, 0.9, pr.z);
        node.style.opacity = op.toFixed(3);
        node.style.visibility = op < 0.01 ? 'hidden' : 'visible';
        node.style.zIndex = String(Math.round(1000 - pr.z * 50));
        if (op >= 0.01) node.style.transform = place(pr.x, pr.s, ax, lay.Y0 + lay.F);
      }
      // Sky: pans as the camera turns. Tiles repeat mirrored, so it never ends, and a
      // full circle moves it by whole tile pairs, so it lines up again.
      const T = manifest.sky.w * lay.F;
      const pxPerRad = (Math.max(1, Math.round((2 * Math.PI * tw * E.stopCams[0].ref) / (2 * T))) * (2 * T)) / (2 * Math.PI);
      const yawOf = (c: Cam, p: number) => p + Math.PI + wrapPi(Math.atan2(c.fwd[1], c.fwd[0]) - p - Math.PI);
      const yaw0 = yawOf(E.stopCams[0], rad(E.views[0].angle));
      const off = (yawOf(cam, phi) - yaw0) * pxPerRad;
      const x0 = lay.X0 + manifest.sky.x * lay.F;
      const j0 = Math.floor((0 - x0 - off) / T);
      skyTileRefs.current.forEach((node, k) => {
        if (!node) return;
        const j = j0 + k;
        node.style.transform = `translate(${(j * T + off).toFixed(1)}px,0)${Math.abs(j) % 2 === 1 ? ' scaleX(-1)' : ''}`;
      });
      if (groundRef.current) groundRef.current.style.opacity = String(smooth(0, 0.25, moving));

      // Intro settle.
      let q = 0;
      let cover = 0;
      if (a.intro.active) {
        const t = Math.min(1, (now - a.intro.t0) / (INTRO_S * 1000));
        q = 1 - ease(t);
        cover = 1 - smooth(0, 0.35, t);
        if (t >= 1) a.intro.active = false;
      }

      for (const name of Object.keys(DEPTH) as LayerName[]) {
        const node = layerRefs.current[name];
        if (!node) continue;
        const d = DEPTH[name];
        const s = 1 + (Z - 1) * d.zoom * p;
        const si = 1 + 0.07 * q * d.intro;
        const cloud = name === 'sky' && !reduced ? Math.sin(now / 40000) * lay.F * 0.012 : 0;
        const tx = (C[0] - P[0]) * p - a.smoothed[0] * amp * d.par * (1 - p) + cloud;
        const ty = (C[1] - P[1]) * p - a.smoothed[1] * amp * 0.55 * d.par * (1 - p);
        node.style.transform =
          `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) ` +
          `translate(${P[0]}px,${P[1]}px) scale(${s.toFixed(4)}) translate(${-P[0]}px,${-P[1]}px) ` +
          `translate(${C[0]}px,${C[1]}px) scale(${si.toFixed(4)}) translate(${-C[0]}px,${-C[1]}px)`;
        if (name === 'building' && overlayRef.current) overlayRef.current.style.transform = node.style.transform;
        if (name === 'fg') {
          node.style.opacity = String(1 - smooth(0.08, 0.5, p));
          node.style.filter = p > 0.01 ? `blur(${(p * 18).toFixed(1)}px)` : tt >= 0 && !reduced ? `blur(${(Math.sin(Math.PI * tt) * 5).toFixed(1)}px)` : '';
        }
      }
      if (dimRef.current) dimRef.current.style.opacity = String(smooth(0, 0.55, p) * 0.6);
      if (coverRef.current) coverRef.current.style.opacity = String(Math.max(cover, smooth(0.6, 0.98, p)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [manifest, reduced, towers]);


  // ---------- pointer → floor ----------
  const lastTap = useRef<number | null>(null);
  const pickFloor = (clientX: number, clientY: number) => {
    [clientX, clientY] = local(clientX, clientY);
    const a = anim.current;
    const amp = L.mobile ? 4 : 10;
    const offX = -a.smoothed[0] * amp;
    const offY = -a.smoothed[1] * amp * 0.55;
    const x = ((clientX - offX - L.X0) / L.F) * el.width;
    const y = ((clientY - offY - L.Y0) / L.F) * el.height;
    return floorAt(faces, x, y, floorCount);
  };
  const busy = () => zooming || turning || anim.current.intro.active;

  /** Is this stage point on one of the other towers in view? */
  const onOtherTower = (x: number, y: number) => {
    const fi = frameInfo;
    const tw = fi.width * L.F;
    const ax = L.X0 + fi.centre * L.F;
    const ay = L.Y0 + L.F * 0.9;
    const yh = ay - ORBIT.eye * L.F;
    const cam = stopCams[viewIndex];
    return towers.some((t) => {
      if (t.id === tower.id) return false;
      const homeIdx = views.findIndex((v) => v.towerId === t.id);
      const d0 = homeIdx >= 0 ? stopCams[homeIdx].ref : 1;
      const { x: dx, s: sc } = viewOf(cam, siteOf(t.id), d0, d0);
      const map = (px: number, py: number): Point => [ax + dx * tw + (px - ax) * sc, ay + (ay - yh) * (sc - 1) + (py - ay) * sc];
      const [x0, y0] = map(L.X0 + (fi.centre - fi.width / 2) * L.F, L.Y0 + fi.roof * L.F);
      const [x1, y1] = map(L.X0 + (fi.centre + fi.width / 2) * L.F, L.Y0 + 0.9 * L.F);
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    });
  };
  const [overBack, setOverBack] = useState(false);

  const onPointerMove = (e: RPointerEvent) => {
    const [px, py] = local(e.clientX, e.clientY);
    anim.current.pointer = [(px / L.vw) * 2 - 1, (py / L.vh) * 2 - 1];
    if (e.pointerType !== 'mouse' || busy()) return;
    const f = pickFloor(e.clientX, e.clientY);
    if (f !== hovered) onHover(f);
    const back = f === null && onOtherTower(px, py);
    if (back !== overBack) setOverBack(back);
  };
  const onClick = (e: RMouseEvent) => {
    if (busy()) return;
    const f = pickFloor(e.clientX, e.clientY);
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || L.mobile;
    if (f === null) {
      onHover(null);
      lastTap.current = null;
      const [px, py] = local(e.clientX, e.clientY);
      if (onOtherTower(px, py)) onTowerClick?.();
      return;
    }
    // Touch: first tap previews, a second tap on the same floor opens it.
    if (touch && lastTap.current !== f) {
      lastTap.current = f;
      onHover(f);
      return;
    }
    lastTap.current = null;
    zoomTo(f);
  };

  // ---------- render ----------
  if (!manifest) {
    return (
      <div ref={rootRef} className="absolute inset-0 grid place-items-center bg-ink-900">
        <div className="text-center">
          <div className="mx-auto h-px w-40 overflow-hidden bg-white/10">
            <div className="h-full w-1/3 animate-[loading_1.2s_ease-in-out_infinite] bg-brass-400" />
          </div>
          <p className="eyebrow mt-4">{project.branding.wordmark}</p>
        </div>
      </div>
    );
  }

  const url = (f: string) => `${el.assets}/${f}`;
  const night = time === 'night';
  const evening = time === 'evening';
  const frameStyle = rectStyle({ file: '', x: 0, y: 0, w: 1, h: 1 }, L);
  const bands = hovered !== null ? floorBands(hovered) : [];

  // A tower with fewer floors than the photo: cut the photo above its roof and add a parapet.
  const photoTop = Math.max(...faces.map((f) => f.levels[0]));
  const levelLine = (f: (typeof faces)[number], level: number) => floorQuad(f, level).slice(0, 2);
  const towerShape = (t: Tower) => {
    const count = t.floors.length;
    const roofLevel = count < photoTop ? count + 0.32 : null;
    let clip: string | undefined;
    if (roofLevel !== null) {
      const b = manifest.building;
      const pct = ([x, y]: Point) =>
        `${(((x / el.width - b.x) / b.w) * 100).toFixed(3)}% ${(((y / el.width - b.y) / b.h) * 100).toFixed(3)}%`;
      const pts = [...faces].sort((p, q) => p.quad[0][0] - q.quad[0][0]).flatMap((f) => levelLine(f, roofLevel));
      const first = pct(pts[0]).split(' ')[1];
      const last = pct(pts[pts.length - 1]).split(' ')[1];
      clip = `polygon(0% 100%, 0% ${first}, ${pts.map(pct).join(', ')}, 100% ${last}, 100% 100%)`;
    }
    return { count, roofLevel, clip, shadeTop: roofLevel ?? count + 1 };
  };
  const summary = hovered !== null ? floorSummary(project, tower.id, hovered) : null;

  // Card anchor: right end of the floor band, on screen.
  let card: { x: number; y: number; lx: number; ly: number } | null = null;
  if (bands.length && !L.mobile) {
    const pts = bands.flat().map(toScreen);
    const right = pts.reduce((m, p) => (p[0] > m[0] ? p : m));
    const near = (400 / el.width) * L.F;
    const ys = pts.filter((p) => p[0] > right[0] - near).map((p) => p[1]);
    const lx = right[0];
    const ly = (Math.min(...ys) + Math.max(...ys)) / 2;
    card = { lx, ly, x: lx + Math.max(56, L.F * 0.05), y: ly };
  }

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 overflow-hidden bg-ink-900 select-none"
      style={{ cursor: (hovered !== null || overBack) && !zooming && !turning ? 'pointer' : 'default' }}
      onPointerMove={onPointerMove}
      onPointerLeave={(e) => e.pointerType === 'mouse' && !zooming && onHover(null)}
      onClick={onClick}
    >
      {/* ---- Sky ---- */}
      <div ref={(n) => void (layerRefs.current.sky = n)} className="absolute inset-0 origin-top-left will-change-transform" style={{ isolation: 'isolate' }}>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(#8fb0d6, #b9cbe0)' }} />
        <div className="absolute inset-0" style={fade(night, { background: 'linear-gradient(#03081a, #0a1533 55%, #1a2550)' })} />
        <div
          className="absolute inset-0"
          style={{
            // A smaller frame (phones) leaves sky to fill above it.
            ...(L.Y0 > 0 && { transform: `scale(${((L.Y0 + L.F) / L.F).toFixed(4)})`, transformOrigin: `50% ${L.Y0 + L.F}px` }),
          }}
        >
          {/* Sky tiles, panned by the camera; every other one mirrored so they join seamlessly. */}
          {[0, 1, 2, 3].map((k) => (
            <div key={k} ref={(n) => void (skyTileRefs.current[k] = n)} style={{ ...rectStyle({ ...manifest.sky, x: manifest.sky.x - 1 / L.F, w: manifest.sky.w + 2 / L.F }, L), transformOrigin: '50% 50%' }}>
              <img src={url(manifest.sky.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].sky, transition: 'filter 1.2s ease' }} />
              {/* The photo's sky behind the tower is a soft fill; cover it with real clouds from the side, which shows once the camera turns. */}
              <div
                className="absolute inset-y-0"
                style={{
                  left: '37%',
                  width: '23%',
                  backgroundImage: `url(${url(manifest.sky.file)})`,
                  backgroundSize: `${(100 / 23) * 100}% 100%`,
                  backgroundPosition: `${(72 / (100 - 23)) * 100}% 0`,
                  filter: GRADE[time].sky,
                  transition: 'filter 1.2s ease',
                  maskImage: 'linear-gradient(to right, transparent, black 22%, black 78%, transparent)',
                  WebkitMaskImage: 'linear-gradient(to right, transparent, black 22%, black 78%, transparent)',
                }}
              />
            </div>
          ))}
          {/* Evening: sunset colours on the clouds, a low sun glowing from the right. */}
          <div className="absolute inset-0" style={fade(evening, { mixBlendMode: 'color', background: 'linear-gradient(to top, rgba(255,140,60,.85), rgba(255,110,96,.8) 25%, rgba(222,92,140,.72) 48%, rgba(124,96,184,.66) 72%, rgba(62,92,170,.6))' })} />
          <div className="absolute inset-0" style={fade(evening, { mixBlendMode: 'soft-light', background: 'linear-gradient(to top, rgba(255,170,90,.9), rgba(255,140,120,.35) 50%, rgba(80,100,190,.3))' })} />
          <div className="absolute inset-0" style={fade(evening, { mixBlendMode: 'screen', background: 'radial-gradient(55% 42% at 80% 82%, rgba(255,206,140,.85), rgba(255,150,90,.3) 40%, transparent 72%)' })} />
          {/* Night: deep blue sky, clouds still visible, warm city glow on the horizon. */}
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'color', background: 'linear-gradient(rgba(26,44,120,.9), rgba(44,66,150,.85) 55%, rgba(98,78,150,.8) 82%, rgba(170,96,110,.75))' })} />
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'screen', background: 'linear-gradient(rgba(30,50,130,.35), transparent 60%)' })} />
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'screen', background: 'radial-gradient(75% 34% at 50% 100%, rgba(255,150,90,.5), rgba(200,100,140,.18) 50%, transparent 75%)' })} />
        </div>
      </div>

      {/* ---- Building ---- */}
      <div ref={(n) => void (layerRefs.current.building = n)} className="absolute inset-0 origin-top-left will-change-transform" style={{ isolation: 'isolate' }}>
        {towers.map((t) => {
          const front = t.id === tower.id;
          const shape = towerShape(t);
          return (
            <div key={t.id} ref={(n) => void (instRefs.current[t.id] = n)} className="absolute inset-0 origin-top-left will-change-transform">
          <div style={{ ...rectStyle(manifest.building, L), clipPath: shape.clip }}>
            <img src={url(manifest.building.file)} alt={`${project.name} ${t.name}`} draggable={false} className="size-full" style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }} />
            {shape.roofLevel !== null && (
              <svg
                viewBox={`${manifest.building.x * el.width} ${manifest.building.y * el.width} ${manifest.building.w * el.width} ${manifest.building.h * el.width}`}
                preserveAspectRatio="none"
                className="absolute inset-0 size-full"
                style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }}
              >
                {faces.map((f, i) => {
                  const lit = f.facing === 'right';
                  const base = levelLine(f, shape.count + 0.02);
                  const top = levelLine(f, shape.roofLevel!);
                  const shadow = levelLine(f, shape.count - 0.06);
                  return (
                    <g key={i}>
                      <polygon points={polygonPoints([shadow[0], shadow[1], base[1], base[0]])} fill="rgba(30,32,38,.55)" />
                      <polygon points={polygonPoints([top[0], top[1], base[1], base[0]])} fill={lit ? '#e9e8e3' : '#c9cac7'} />
                      <polygon points={polygonPoints([top[0], top[1], levelLine(f, shape.roofLevel! - 0.05)[1], levelLine(f, shape.roofLevel! - 0.05)[0]])} fill={lit ? '#f7f6f2' : '#dcdcd8'} />
                    </g>
                  );
                })}
              </svg>
            )}
            {/* Evening: sun from the right, the left faces fall into shade. */}
            <div className="absolute inset-0" style={fade(evening, { ...masked(url(manifest.building.file)), mixBlendMode: 'soft-light', background: 'linear-gradient(to left, rgba(255,150,70,.95), rgba(255,140,110,.45) 55%, rgba(200,120,170,.25))' })} />
            <div className="absolute inset-0" style={fade(evening, { ...masked(url(manifest.building.file)), mixBlendMode: 'screen', background: 'linear-gradient(to left, rgba(255,176,96,.32), transparent 45%)' })} />
            <div className="absolute inset-0" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'multiply', background: 'linear-gradient(to top, rgba(40,30,60,.35), transparent 45%)' })} />
            <div className="absolute inset-0" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'multiply', background: '#7085c8' })} />
            <div className="absolute inset-0" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'screen', background: 'linear-gradient(rgba(60,90,190,.22), transparent 55%)' })} />
            {/* Night: lit windows and a soft glow around them. */}
            <img src={url(manifest.windows.file)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'screen', transitionDelay: night ? '0.5s' : '0s' })} />
            <img src={url(manifest.windows.file)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'screen', filter: 'blur(14px) brightness(1.4)', transitionDelay: night ? '0.7s' : '0s' })} />
            <div className="absolute inset-0" style={fade(night, { ...masked(url(manifest.building.file)), mixBlendMode: 'screen', background: 'linear-gradient(to top, rgba(255,190,120,.28), transparent 28%)' })} />
            {/* Distance haze: the tower behind sits further into the air. */}
            <div
              ref={(n) => void (hazeRefs.current[t.id] = n)}
              className="absolute inset-0"
              style={{ ...masked(url(manifest.building.file)), background: HAZE[time], opacity: front ? 0 : 0.1, transition: 'background-color 1.2s ease' }}
            />
          </div>

          {/* Face shading for the evening sun. */}
          <svg viewBox={`0 0 ${el.width} ${el.height}`} style={{ ...frameStyle, ...fade(evening), mixBlendMode: 'multiply', pointerEvents: 'none' }}>
            {faces
              .filter((f) => f.facing === 'left')
              .map((f, i) => {
                const top = floorQuad(f, shape.shadeTop);
                const bottom = floorQuad(f, 0);
                return <polygon key={i} points={polygonPoints([top[0], top[1], bottom[2], bottom[3]])} fill="rgba(120,100,170,.34)" />;
              })}
          </svg>
            </div>
          );
        })}

        {/* Floor highlight (under the trees) and focus dimming for the fly-in. */}
        <svg viewBox={`0 0 ${el.width} ${el.height}`} style={{
            ...frameStyle,
            zIndex: 5000,
            pointerEvents: 'none',
            overflow: 'visible',
          }}
        >
          <g ref={dimRef} style={{ opacity: 0 }}>
            <path
              fillRule="evenodd"
              fill="#060a14"
              d={`M-6000,-6000H12000V12000H-6000Z ${bands.map((b) => `M${polygonPoints(b).replace(/ /g, 'L')}Z`).join(' ')}`}
            />
          </g>
          {bands.map((b, i) => (
            <g key={i} style={{ mixBlendMode: 'screen' }}>
              <polygon points={polygonPoints(b)} fill={night ? 'rgba(255,214,160,.32)' : 'rgba(255,236,200,.34)'} />
              {/* Glow from stacked strokes: an SVG blur filter here stalls the page on fast hover. */}
              <polygon points={polygonPoints(b)} fill="none" stroke="#f0cf96" strokeWidth={44} strokeLinejoin="round" opacity={0.1} />
              <polygon points={polygonPoints(b)} fill="none" stroke="#f0cf96" strokeWidth={26} strokeLinejoin="round" opacity={0.16} />
              <polygon points={polygonPoints(b)} fill="none" stroke="#f0cf96" strokeWidth={13} strokeLinejoin="round" opacity={0.3} />
              <polygon points={polygonPoints(b)} fill="none" stroke="#f6dcae" strokeWidth={5} strokeLinejoin="round" />
            </g>
          ))}
        </svg>

      </div>

      {/* Ground under the trees: only seen while the camera moves, where a belt has risen off the bottom edge. */}
      <div
        ref={groundRef}
        className="pointer-events-none absolute inset-x-0 bottom-0"
        style={{
          top: L.Y0 + L.F * 0.8,
          opacity: 0,
          background: `linear-gradient(to bottom, transparent, ${night ? '#05070d' : evening ? '#1d1a1c' : '#28302a'} 30%)`,
        }}
      />

      {/* ---- Foreground ---- */}
      <div ref={(n) => void (layerRefs.current.fg = n)} className="absolute inset-0 origin-top-left will-change-transform" style={{ isolation: 'isolate' }}>
        {/* Belts of trees round the site; each is a cut-out of the photo's foreground, every other one mirrored. */}
        {belts.map((b) => {
          const r = manifest.fg;
          // Fade the padding the bake added past the photo's edge (on the right, or left when mirrored).
          const mask = b.mirror
            ? 'linear-gradient(to right, transparent 20%, black 31%, black 90%, transparent)'
            : 'linear-gradient(to right, transparent, black 10%, black 69%, transparent 80%)';
          return (
            <div
              key={b.id}
              ref={(n) => void (beltRefs.current[b.id] = n)}
              className="absolute inset-0 origin-top-left"
              style={{ visibility: 'hidden' }}
            >
              <div style={{ ...rectStyle(r, L), maskImage: mask, WebkitMaskImage: mask }}>
                <div className="size-full" style={{ transform: b.mirror ? 'scaleX(-1)' : undefined }}>
                  <img src={url(r.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].fg, transition: 'filter 1.2s ease' }} />
                  {manifest.lamps.map(([x, y], i) => (
                    <div
                      key={i}
                      className="pointer-events-none absolute -translate-1/2 rounded-full"
                      style={fade(night, {
                        left: `${((x - r.x) / r.w) * 100}%`,
                        top: `${((y - r.y) / r.h) * 100}%`,
                        width: L.F * (i === 0 ? 0.11 : 0.07),
                        height: L.F * (i === 0 ? 0.11 : 0.07),
                        mixBlendMode: 'screen',
                        background: 'radial-gradient(circle, rgba(255,214,150,.95) 0%, rgba(255,180,100,.35) 18%, rgba(255,160,90,.08) 45%, transparent 70%)',
                        transitionDelay: night ? '0.9s' : '0s',
                      })}
                    />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Floor card: always on top, never behind a tower or the trees. */}
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 origin-top-left">
        {card && summary && !zooming && <FloorCard summary={summary} anchor={[card.lx + 8, card.ly]} at={[card.x, card.y]} />}
      </div>

      {/* Phones: ground fades into the page below the photo (fixed, so the camera move can't open a gap). */}
      {L.Y0 + L.F < L.vh && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0"
          style={{ top: L.Y0 + L.F - 70, background: 'linear-gradient(to bottom, transparent, #0a0f1c 60px)' }}
        />
      )}

      {/* ---- Atmosphere: haze, vignette, film grain ---- */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 55% 45%, transparent 55%, rgba(5,8,18,.55))' }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4" style={{ background: 'linear-gradient(to top, rgba(7,11,21,.55), transparent)' }} />
      <div className="grain pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay" />
      <div ref={coverRef} className="pointer-events-none absolute inset-0 bg-ink-900" style={{ opacity: 1 }} />
    </div>
  );
});

export type { HeroManifest };
