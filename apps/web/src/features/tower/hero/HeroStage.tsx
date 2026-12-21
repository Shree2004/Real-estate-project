import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as RMouseEvent,
  type PointerEvent as RPointerEvent,
} from 'react';
import { floorSummary, type EstateView, type Point, type Project, type TimeOfDay, type Tower } from '@re/shared';
import { floorAt, floorBands as bandsOf, floorQuad, insidePolygon, polygonPoints, prepareFaces, type PreparedFace } from './elevation';
import { FloorCard } from './FloorCard';
import { useHeroAssets, type HeroManifest, type LayerRect } from './useHeroAssets';

/**
 * The front page: the developer's render split into depth layers (sky, towers,
 * foreground) that move with parallax, are shown at day, sunset or night, and
 * let you pick a floor. Hovering a floor leans in a little; clicking flies the camera into it.
 */

export interface HeroHandle {
  zoomTo: (floor: number) => void;
  /**
   * Turn the camera round the estate to another view, the short way round (so going
   * back retraces the way you came). onSwap() runs when the move ends; make that view
   * the active one there.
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
  /** A click on neither a floor nor another tower. */
  onEmptyClick?: () => void;
}

// How far each layer reacts: parallax, zoom and intro, relative to the building.
const DEPTH = {
  sky: { par: 0.25, zoom: 0.45, intro: 0.45 },
  building: { par: 1, zoom: 1, intro: 1 },
  fg: { par: 2.1, zoom: 1.85, intro: 1.8 },
} as const;
/**
 * How far the view leans in on a hovered floor (the floors are small on a 40-storey tower).
 * Every layer leans the same, so the trees never slide off the ground behind them.
 */
const HOVER_ZOOM = 1.22;
type LayerName = keyof typeof DEPTH;
/**
 * Going between towers turns the camera a little on the spot: the view pans across the render
 * until the next tower stands in the middle. While it moves, the trees slide a touch further and
 * the sky a touch less, for depth; at rest everything is exactly the render.
 */
const TURN_S = 1.35;
const TURN_DEPTH = { sky: -0.05, fg: 0.06 };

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
  // Towers close: roof just under the header, and the bottom edge just past the road, so the
  // trees in front take a thin strip and the towers fill the height.
  const top = 92;
  const ground = 0.88;
  const F = Math.min((vh - top) / (ground - roof), (0.62 * vw) / bWidth);
  return { vw, vh, F, X0: vw * (multi ? 0.46 : 0.5) - bCentre * F, Y0: vh - ground * F, mobile };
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

// CSS grades. Day and sunset are baked layers as they are (day is graded from the render in the
// bake); night darkens the sunset layers. Filter lists keep the same functions so they animate.
const GRADE: Record<TimeOfDay, Record<LayerName, string>> = {
  day: {
    sky: 'brightness(1) saturate(1) contrast(1) sepia(0) hue-rotate(0deg)',
    building: 'brightness(1) saturate(1) contrast(1) sepia(0) hue-rotate(0deg)',
    fg: 'brightness(1) saturate(1) contrast(1) sepia(0) hue-rotate(0deg)',
  },
  sunset: {
    sky: 'brightness(1) saturate(1.04) contrast(1.02) sepia(0) hue-rotate(0deg)',
    building: 'brightness(1) saturate(1.03) contrast(1.02) sepia(0) hue-rotate(0deg)',
    fg: 'brightness(1) saturate(1.03) contrast(1.02) sepia(0) hue-rotate(0deg)',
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
  { project, tower, time, hovered, onHover, onEnterFloor, onZoomStart, onZoomEnd, returnFrom, mobileTop = 84, views, viewIndex, onTowerClick, onEmptyClick },
  ref,
) {
  const el = tower.elevation;
  const { manifest, error } = useHeroAssets(el.assets);
  /** Floor faces of every tower; each tower is drawn centred on the same spot of the frame. */
  const facesOf = useMemo(
    () => Object.fromEntries(project.towers.map((t) => [t.id, prepareFaces(t.elevation)])) as Record<string, PreparedFace[]>,
    [project.towers],
  );
  const faces = facesOf[tower.id];
  const floorCount = tower.floors.length;

  // Extent of the first tower in photo fractions, for framing. Every view frames the same way,
  // so nothing jumps when the camera arrives at another tower.
  const refEl = project.towers[0].elevation;
  const frameInfo = useMemo(() => {
    const xs = refEl.outline.map((p) => p[0]);
    const ys = refEl.outline.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return { roof: Math.min(...ys) / refEl.height, width: (maxX - minX) / refEl.width, centre: (minX + maxX) / 2 / refEl.width };
  }, [refEl]);
  /** Each tower's own extent, frame px, for clicking a tower in the background. */
  const boundsOf = useMemo(
    () =>
      Object.fromEntries(
        project.towers.map((t) => {
          const xs = t.elevation.outline.map((p) => p[0]);
          const ys = t.elevation.outline.map((p) => p[1]);
          return [t.id, { x0: Math.min(...xs), x1: Math.max(...xs), top: Math.min(...ys) }];
        }),
      ),
    [project.towers],
  );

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
    turn: null as null | { t0: number; dur: number; from: number; to: number; onSwap?: () => void },
    /** Lean-in on the hovered floor: scale and its origin (stage px). */
    hover: { s: 1, O: [0, 0] as Point },
    /** Whether the layers are currently promoted for movement (will-change). */
    composited: false,
    /** The scale the layers were last painted at; frames left with promotion off to repaint sharp. */
    paintedScale: 1,
    repaint: 0,
  });
  /** Centre of the hovered floor on the stage, or null; the animation loop leans in on it. */
  const hoverAt = useRef<Point | null>(null);
  const viewIdxRef = useRef(viewIndex);
  viewIdxRef.current = viewIndex;

  const towers = project.towers;
  /** How far the view is panned at each stop: its tower's place in the render, frame units. */
  const panOf = useCallback((i: number) => manifest?.towers[views[i]?.towerId]?.offset ?? 0, [manifest, views]);
  const panRef = useRef(panOf);
  panRef.current = panOf;
  const skyRef = useRef<HTMLDivElement>(null);
  const fgSetRef = useRef<HTMLDivElement>(null);

  // One copy of the building per tower, each standing in its own place on the plot.
  const instRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [zooming, setZooming] = useState(false);
  const [turning, setTurning] = useState(false);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  /** Band of a floor across all faces, photo px. */
  const floorBands = useCallback((n: number) => bandsOf(faces, n), [faces]);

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
      if (anim.current.zoom || anim.current.turn || anim.current.intro.active || !manifest) return;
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
      // Going back retraces the same pan.
      const dur = TURN_S * (reduced ? 0.5 : 1);
      anim.current.turn = { t0: performance.now(), dur, from: viewIndex, to, onSwap };
    },
    [manifest, onHover, reduced, viewIndex],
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

      // Pan between towers. It holds the last pose until the page has made the new view active.
      let pan = panRef.current(viewIdxRef.current);
      let swing = 0;
      if (a.turn) {
        const tr = a.turn;
        const t = Math.min(1, (now - tr.t0) / (tr.dur * 1000));
        const e = t * t * t * (t * (6 * t - 15) + 10);
        const p0 = panRef.current(tr.from);
        const p1 = panRef.current(tr.to);
        pan = p0 + (p1 - p0) * e;
        swing = Math.sin(Math.PI * t) * (p1 - p0);
        if (t >= 1) {
          if (tr.onSwap) {
            const swap = tr.onSwap;
            tr.onSwap = undefined;
            swap();
          }
          if (viewIdxRef.current === tr.to) {
            a.turn = null;
            setTurning(false);
          }
        }
      }
      towers.forEach((t) => {
        const node = instRefs.current[t.id];
        if (node) node.style.transform = `translate3d(${(((manifest.towers[t.id]?.offset ?? 0) - pan) * lay.F).toFixed(1)}px,0,0)`;
      });
      if (fgSetRef.current) fgSetRef.current.style.transform = `translate3d(${((-pan - swing * TURN_DEPTH.fg) * lay.F).toFixed(1)}px,0,0)`;
      if (skyRef.current) skyRef.current.style.transform = `translate3d(${((-pan - swing * TURN_DEPTH.sky) * lay.F).toFixed(1)}px,0,0)`;

      // Intro settle.
      let q = 0;
      let cover = 0;
      if (a.intro.active) {
        const t = Math.min(1, (now - a.intro.t0) / (INTRO_S * 1000));
        q = 1 - ease(t);
        cover = 1 - smooth(0, 0.35, t);
        if (t >= 1) a.intro.active = false;
      }

      // Lean in on the hovered floor, gently, and back out when nothing is hovered.
      const hv = a.hover;
      const at = hoverAt.current;
      const lean = at && !a.zoom && !a.turn && !a.intro.active && !reduced ? HOVER_ZOOM : 1;
      if (at && hv.s < 1.002) hv.O = [at[0], at[1]];
      else if (at) {
        hv.O[0] += (at[0] - hv.O[0]) * 0.1;
        hv.O[1] += (at[1] - hv.O[1]) * 0.1;
      }
      hv.s += (lean - hv.s) * 0.08;
      if (Math.abs(hv.s - lean) < 0.0005) hv.s = lean;
      // Layers stay composited, so the parallax drift and the pan between towers only move
      // painted images (no repaint each frame). A composited layer keeps the sharpness it was
      // painted at, so once a lean-in or zoom settles at a new scale, promotion is dropped for a
      // couple of frames and the browser paints the towers again at their real size.
      const scaling = Boolean(a.zoom || a.intro.active || hv.s !== lean);
      if (!scaling && Math.abs(hv.s - a.paintedScale) > 0.001) {
        a.paintedScale = hv.s;
        a.repaint = 2;
      }
      const promote = scaling || a.repaint === 0;
      if (a.repaint > 0) a.repaint--;
      if (promote !== a.composited) {
        a.composited = promote;
        const panned = [...Object.values(layerRefs.current), ...Object.values(instRefs.current), skyRef.current, fgSetRef.current];
        for (const n of panned) if (n) n.style.willChange = promote ? 'transform' : 'auto';
      }
      // The floor card keeps its own size while the view leans in.
      overlayRef.current?.style.setProperty('--unlean', (1 / hv.s).toFixed(4));

      for (const name of Object.keys(DEPTH) as LayerName[]) {
        const node = layerRefs.current[name];
        if (!node) continue;
        const d = DEPTH[name];
        const hs = hv.s;
        const s = 1 + (Z - 1) * d.zoom * p;
        const si = 1 + 0.07 * q * d.intro;
        const cloud = name === 'sky' && !reduced ? Math.sin(now / 40000) * lay.F * 0.012 : 0;
        const tx = (C[0] - P[0]) * p - a.smoothed[0] * amp * d.par * (1 - p) + cloud;
        const ty = (C[1] - P[1]) * p - a.smoothed[1] * amp * 0.55 * d.par * (1 - p);
        node.style.transform =
          (hs !== 1 ? `translate(${hv.O[0].toFixed(1)}px,${hv.O[1].toFixed(1)}px) scale(${hs.toFixed(4)}) translate(${(-hv.O[0]).toFixed(1)}px,${(-hv.O[1]).toFixed(1)}px) ` : '') +
          `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) ` +
          `translate(${P[0]}px,${P[1]}px) scale(${s.toFixed(4)}) translate(${-P[0]}px,${-P[1]}px) ` +
          `translate(${C[0]}px,${C[1]}px) scale(${si.toFixed(4)}) translate(${-C[0]}px,${-C[1]}px)`;
        if (name === 'building' && overlayRef.current) overlayRef.current.style.transform = node.style.transform;
        if (name === 'fg') {
          node.style.opacity = String(1 - smooth(0.08, 0.5, p));
          node.style.filter = p > 0.01 ? `blur(${(p * 18).toFixed(1)}px)` : '';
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
  /** Stage point with the hover lean-in taken off (as if the view were not leaning). */
  const unlean = ([x, y]: Point): Point => {
    const { s, O } = anim.current.hover;
    return [O[0] + (x - O[0]) / s, O[1] + (y - O[1]) / s];
  };
  const pickFloor = (clientX: number, clientY: number) => {
    [clientX, clientY] = unlean(local(clientX, clientY));
    const a = anim.current;
    const amp = L.mobile ? 4 : 10;
    const offX = -a.smoothed[0] * amp;
    const offY = -a.smoothed[1] * amp * 0.55;
    const x = ((clientX - offX - L.X0) / L.F) * el.width;
    const y = ((clientY - offY - L.Y0) / L.F) * el.height;
    if (!insidePolygon(el.outline, x, y)) return null;
    return floorAt(faces, x, y, floorCount);
  };
  const busy = () => zooming || turning || anim.current.intro.active;

  /** Is this stage point on one of the other towers in view? */
  const onOtherTower = (sx: number, sy: number) => {
    const [x, y] = unlean([sx, sy]);
    const pan = panOf(viewIndex);
    return towers.some((t) => {
      if (t.id === tower.id) return false;
      const dx = ((manifest?.towers[t.id]?.offset ?? 0) - pan) * L.F;
      const b = boundsOf[t.id];
      const x0 = L.X0 + (b.x0 / el.width) * L.F + dx;
      const x1 = L.X0 + (b.x1 / el.width) * L.F + dx;
      const y0 = L.Y0 + (b.top / el.height) * L.F;
      return x >= x0 && x <= x1 && y >= y0 && y <= L.Y0 + 0.9 * L.F;
    });
  };
  const [overBack, setOverBack] = useState(false);
  const clipId = `hero-tower-${useId().replace(/:/g, '')}`;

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
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || L.mobile;
    // With a mouse, open the floor that is lit and named on screen: picking afresh from the
    // click point, under the lean-in and parallax, can land on the floor next to it.
    const f = !touch && hovered !== null ? hovered : pickFloor(e.clientX, e.clientY);
    if (f === null) {
      onHover(null);
      lastTap.current = null;
      const [px, py] = local(e.clientX, e.clientY);
      if (onOtherTower(px, py)) onTowerClick?.();
      else onEmptyClick?.();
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
  if (!manifest && error) {
    return (
      <div ref={rootRef} className="absolute inset-0 grid place-items-center bg-ink-900">
        <div className="text-center">
          <p className="text-[14px] text-white/80">The tower view didn&rsquo;t load.</p>
          <button onClick={() => window.location.reload()} className="mt-4 h-10 rounded-full border border-white/15 px-5 text-[12.5px] text-white hover:border-brass-300 hover:text-brass-300">
            Try again
          </button>
        </div>
      </div>
    );
  }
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
  const day = time === 'day';
  const frameStyle = rectStyle({ file: '', x: 0, y: 0, w: 1, h: 1 }, L);
  const bands = hovered !== null ? floorBands(hovered) : [];
  {
    // The loop leans in on the hovered floor's centre.
    const pts = bands.flat();
    hoverAt.current = pts.length
      ? toScreen([(Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2, pts.reduce((m, p) => m + p[1], 0) / pts.length])
      : null;
  }

  // A tower with fewer floors than its photo: cut the photo above its roof and add a parapet.
  const levelLine = (f: PreparedFace, level: number) => floorQuad(f, level).slice(0, 2);
  const towerShape = (t: Tower) => {
    const tf = facesOf[t.id];
    const b = manifest.towers[t.id].building;
    const count = t.floors.length;
    const photoTop = tf[0].levels[0];
    const roofLevel = count < photoTop ? count + 0.32 : null;
    let clip: string | undefined;
    if (roofLevel !== null) {
      const pct = ([x, y]: Point) =>
        `${(((x / el.width - b.x) / b.w) * 100).toFixed(3)}% ${(((y / el.width - b.y) / b.h) * 100).toFixed(3)}%`;
      const pts = tf.filter((f) => !f.follows).sort((p, q) => p.quad[0][0] - q.quad[0][0]).flatMap((f) => levelLine(f, roofLevel));
      const first = pct(pts[0]).split(' ')[1];
      const last = pct(pts[pts.length - 1]).split(' ')[1];
      clip = `polygon(0% 100%, 0% ${first}, ${pts.map(pct).join(', ')}, 100% ${last}, 100% 100%)`;
    }
    return { faces: tf, count, roofLevel, clip };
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
    // Keep clear of the tower arrow (right edge, mid-height): step above or below it. Worked out
    // on screen, with the lean-in applied, then taken back into the leaning layer.
    const O = hoverAt.current ?? [lx, ly];
    const k = HOVER_ZOOM;
    const halfH = 48;
    const cardRight = O[0] + k * (card.x - O[0]) + 320;
    const sy = O[1] + k * (card.y - O[1]);
    const arrowTop = L.vh / 2 - 34 - 12;
    const arrowBottom = L.vh / 2 + 34 + 12;
    if (cardRight > L.vw - 250 && sy + halfH > arrowTop && sy - halfH < arrowBottom) {
      const to = sy < L.vh / 2 ? arrowTop - halfH : arrowBottom + halfH;
      card.y = O[1] + (to - O[1]) / k;
    }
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
      <div ref={(n) => void (layerRefs.current.sky = n)} className="absolute inset-0 origin-top-left" style={{ isolation: 'isolate' }}>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(#21498f, #3c66ad)' }} />
        <div className="absolute inset-0" style={fade(night, { background: 'linear-gradient(#03081a, #0a1533 55%, #1a2550)' })} />
        <div
          className="absolute inset-0"
          style={{
            // A smaller frame (phones) leaves sky to fill above it.
            ...(L.Y0 > 0 && { transform: `scale(${((L.Y0 + L.F) / L.F).toFixed(4)})`, transformOrigin: `50% ${L.Y0 + L.F}px` }),
          }}
        >
          {/* Sky tiles, panned by the camera; every other one mirrored so they join seamlessly. */}
          <div ref={skyRef} className="absolute inset-0">
            <div style={rectStyle(manifest.sky, L)}>
              <img src={url(manifest.sky.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].sky, transition: 'filter 1.2s ease' }} />
              {manifest.sky.dayFile && <img src={url(manifest.sky.dayFile)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(day)} />}
            </div>
          </div>
          {/* Night: deep blue sky, clouds still visible, warm city glow on the horizon. */}
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'color', background: 'linear-gradient(rgba(22,36,104,.92), rgba(36,56,136,.88) 55%, rgba(70,64,132,.84) 80%, rgba(120,80,110,.8))' })} />
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'multiply', background: 'linear-gradient(rgba(70,84,140,.9), rgba(110,110,160,.75) 70%, rgba(150,120,140,.6))' })} />
          <div className="absolute inset-0" style={fade(night, { mixBlendMode: 'screen', background: 'radial-gradient(75% 30% at 50% 92%, rgba(255,150,90,.32), rgba(200,100,140,.12) 50%, transparent 75%)' })} />
        </div>
      </div>

      {/* ---- Towers ---- */}
      <div ref={(n) => void (layerRefs.current.building = n)} className="absolute inset-0 origin-top-left" style={{ isolation: 'isolate' }}>
        {towers.map((t) => {
          const layers = manifest.towers[t.id];
          if (!layers) return null;
          const shape = towerShape(t);
          const b = layers.building;
          const mask = masked(url(b.file));
          return (
            <div key={t.id} ref={(n) => void (instRefs.current[t.id] = n)} className="absolute inset-0 origin-top-left">
              <div style={{ ...rectStyle(b, L), clipPath: shape.clip }}>
                <img src={url(b.file)} alt={`${project.name} ${t.name}`} draggable={false} className="size-full" style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }} />
                {b.dayFile && <img src={url(b.dayFile)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(day)} />}
                {shape.roofLevel !== null && (
                  <svg
                    viewBox={`${b.x * el.width} ${b.y * el.width} ${b.w * el.width} ${b.h * el.width}`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 size-full"
                    style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }}
                  >
                    {shape.faces.map((f, i) => {
                      const base = levelLine(f, shape.count + 0.02);
                      const top = levelLine(f, shape.roofLevel!);
                      const shadow = levelLine(f, shape.count - 0.06);
                      const lip = levelLine(f, shape.roofLevel! - 0.05);
                      return (
                        <g key={i}>
                          <polygon points={polygonPoints([shadow[0], shadow[1], base[1], base[0]])} fill="rgba(30,32,38,.55)" />
                          <polygon points={polygonPoints([top[0], top[1], base[1], base[0]])} fill="#e4dccf" />
                          <polygon points={polygonPoints([top[0], top[1], lip[1], lip[0]])} fill="#f3ede3" />
                        </g>
                      );
                    })}
                  </svg>
                )}
                {/* Night: the facade falls into blue shadow, the lit windows glow. */}
                <div className="absolute inset-0" style={fade(night, { ...mask, mixBlendMode: 'multiply', background: 'linear-gradient(to top, rgba(40,30,60,.35), transparent 45%)' })} />
                <div className="absolute inset-0" style={fade(night, { ...mask, mixBlendMode: 'multiply', background: '#6577b8' })} />
                <div className="absolute inset-0" style={fade(night, { ...mask, mixBlendMode: 'screen', background: 'linear-gradient(rgba(60,90,190,.18), transparent 55%)' })} />
                <img src={url(layers.windows.file)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(night, { ...mask, mixBlendMode: 'screen', transitionDelay: night ? '0.5s' : '0s' })} />
                <img src={url(layers.windows.file)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(night, { ...mask, mixBlendMode: 'screen', filter: 'blur(10px) brightness(1.3)', transitionDelay: night ? '0.7s' : '0s' })} />
                <div className="absolute inset-0" style={fade(night, { ...mask, mixBlendMode: 'screen', background: 'linear-gradient(to top, rgba(255,190,120,.24), transparent 26%)' })} />
              </div>
            </div>
          );
        })}

        {/* Floor highlight (under the trees, inside the tower's outline) and focus dimming for the fly-in. */}
        <svg viewBox={`0 0 ${el.width} ${el.height}`} style={{
            ...frameStyle,
            zIndex: 5000,
            pointerEvents: 'none',
            willChange: 'transform',
            overflow: 'visible',
          }}
        >
          <defs>
            <clipPath id={clipId}>
              <polygon points={polygonPoints(el.outline)} />
            </clipPath>
          </defs>
          <g ref={dimRef} style={{ opacity: 0 }}>
            <path
              fillRule="evenodd"
              fill="#060a14"
              d={`M-6000,-6000H12000V12000H-6000Z ${bands.map((b) => `M${polygonPoints(b).replace(/ /g, 'L')}Z`).join(' ')}`}
            />
          </g>
          <g clipPath={`url(#${clipId})`}>
            {bands.map((b, i) => (
              <g key={i} style={{ mixBlendMode: 'screen' }}>
                <polygon points={polygonPoints(b)} fill={night ? 'rgba(255,214,160,.32)' : 'rgba(255,236,200,.36)'} />
                {/* Glow from stacked strokes: an SVG blur filter here stalls the page on fast hover. */}
                <polygon points={polygonPoints(b)} fill="none" stroke="#f0cf96" strokeWidth={9} strokeLinejoin="round" opacity={0.14} />
                <polygon points={polygonPoints(b)} fill="none" stroke="#f0cf96" strokeWidth={5} strokeLinejoin="round" opacity={0.26} />
                <polygon points={polygonPoints(b)} fill="none" stroke="#f6dcae" strokeWidth={1.6} strokeLinejoin="round" />
              </g>
            ))}
          </g>
        </svg>
      </div>

      {/* ---- Foreground ---- */}
      <div ref={(n) => void (layerRefs.current.fg = n)} className="absolute inset-0 origin-top-left" style={{ isolation: 'isolate' }}>
        {(() => {
          const set = manifest.fg;
          const r = set.layer;
          // Fade the far ends of the widened strip.
          const mask = 'linear-gradient(to right, transparent, black 8%, black 92%, transparent)';
          return (
            <div ref={fgSetRef} className="absolute inset-0">
              <div style={{ ...rectStyle(r, L), maskImage: mask, WebkitMaskImage: mask }}>
                <img src={url(r.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].fg, transition: 'filter 1.2s ease' }} />
                {r.dayFile && <img src={url(r.dayFile)} alt="" draggable={false} className="absolute inset-0 size-full" style={fade(day)} />}
                {/* Night: the clubhouse and lamps keep their own light. */}
                <img
                  src={url(set.lights.file)}
                  alt=""
                  draggable={false}
                  className="absolute inset-0 size-full"
                  // Masked to the foreground: the lights are on black, and outside the trees there is nothing to screen them onto.
                  style={fade(night, { ...masked(url(r.file)), mixBlendMode: 'screen', transitionDelay: night ? '0.6s' : '0s' })}
                />
                {manifest.lamps.map(([x, y], i) => (
                  <div
                    key={i}
                    className="pointer-events-none absolute -translate-1/2 rounded-full"
                    style={fade(night, {
                      left: `${((x - r.x) / r.w) * 100}%`,
                      top: `${((y - r.y) / r.h) * 100}%`,
                      width: L.F * 0.045,
                      height: L.F * 0.045,
                      mixBlendMode: 'screen',
                      background: 'radial-gradient(circle, rgba(255,214,150,.95) 0%, rgba(255,180,100,.35) 18%, rgba(255,160,90,.08) 45%, transparent 70%)',
                      transitionDelay: night ? '0.9s' : '0s',
                    })}
                  />
                ))}
              </div>
            </div>
          );
        })()}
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

      {/* ---- Atmosphere: vignette and film grain ---- */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 55% 45%, transparent 55%, rgba(5,8,18,.5))' }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4" style={{ background: 'linear-gradient(to top, rgba(7,11,21,.5), transparent)' }} />
      <div className="grain pointer-events-none absolute inset-0 opacity-[0.06] mix-blend-overlay" />
      <div ref={coverRef} className="pointer-events-none absolute inset-0 bg-ink-900" style={{ opacity: 1 }} />
    </div>
  );
});

export type { HeroManifest };
