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
import { floorSummary, type Point, type Project, type TimeOfDay, type Tower } from '@re/shared';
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
   * Orbit the camera to another tower: the scene swings away, onSwap() is
   * called at the peak (swap the tower there), then it swings back in.
   */
  turn: (dir: 1 | -1, onSwap: () => void) => void;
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
}

// How far each layer reacts: parallax, zoom and intro, relative to the building.
const DEPTH = {
  sky: { par: 0.25, zoom: 0.45, intro: 0.45 },
  building: { par: 1, zoom: 1, intro: 1 },
  fg: { par: 2.1, zoom: 1.85, intro: 1.8 },
} as const;
type LayerName = keyof typeof DEPTH;
/** Sideways travel per layer during a turn, in viewport widths. */
const ORBIT: Record<LayerName, number> = { sky: 0.06, building: 0.2, fg: 0.55 };

const TURN_S = 1.25;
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
function computeLayout(vw: number, vh: number, roof: number, bWidth: number, bCentre: number, mobileTop: number): Layout {
  const mobile = vw < 768;
  if (mobile) {
    // Phones: the tower sits between the header and the bottom card.
    const bottom = vh - 120;
    const F = Math.min((bottom - mobileTop) / (1 - roof), (0.9 * vw) / bWidth);
    return { vw, vh, F, X0: vw * 0.5 - bCentre * F, Y0: bottom - F, mobile };
  }
  // Tower centred; roof clear of the header, photo bottom just under the viewport bottom.
  const F = Math.min((vh * 0.88) / (1 - roof), (0.56 * vw) / bWidth);
  return { vw, vh, F, X0: vw * 0.5 - bCentre * F, Y0: vh - F + 14, mobile };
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
  { project, tower, time, hovered, onHover, onEnterFloor, onZoomStart, onZoomEnd, returnFrom, mobileTop = 84 },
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
    () => computeLayout(size.vw, size.vh, frameInfo.roof, frameInfo.width, frameInfo.centre, mobileTop),
    [size, frameInfo, mobileTop],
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
  const anim = useRef({
    pointer: [0, 0] as Point,
    smoothed: [0, 0] as Point,
    intro: { t0: 0, active: false },
    zoom: null as null | { floor: number; P: Point; Z: number; from: number; to: number; t0: number; dur: number; done?: () => void },
    p: 0,
    turn: null as null | { t0: number; dur: number; dir: 1 | -1; onSwap?: () => void; done?: () => void },
  });
  const sweepRef = useRef<HTMLDivElement>(null);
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
    (dir: 1 | -1, onSwap: () => void) => {
      if (anim.current.zoom || anim.current.turn || !manifest) return;
      onHover(null);
      setTurning(true);
      anim.current.turn = {
        t0: performance.now(),
        dur: TURN_S * (reduced ? 0.5 : 1),
        dir,
        onSwap,
        done: () => {
          anim.current.turn = null;
          setTurning(false);
        },
      };
    },
    [manifest, onHover, reduced],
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

      // Orbit to another tower: swing out, swap at the peak, swing back in.
      // o runs 0 → ±1, jumps to ∓1 at the swap, then returns to 0.
      let o = 0;
      let sweep = -1;
      if (a.turn) {
        const tr = a.turn;
        const t = Math.min(1, (now - tr.t0) / (tr.dur * 1000));
        if (t < 0.5) {
          const u = t * 2;
          o = tr.dir * u * u * u; // ease-in
        } else {
          if (tr.onSwap) {
            const swap = tr.onSwap;
            tr.onSwap = undefined;
            swap();
          }
          const u = (t - 0.5) * 2;
          o = -tr.dir * Math.pow(1 - u, 3); // ease-out
        }
        sweep = t;
        if (t >= 1 && tr.done) {
          const done = tr.done;
          tr.done = undefined;
          done();
        }
      }
      const ao = Math.abs(o);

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
        // Orbit: near layers slide further than far ones; the tower itself turns.
        const ox = -o * lay.vw * ORBIT[name];
        let turnT = '';
        if (name === 'building' && ao > 0) {
          const bx = lay.X0 + frameInfoRef.current.centre * lay.F;
          const by = lay.Y0 + lay.F * 0.6;
          turnT =
            ` translate(${bx.toFixed(1)}px,${by.toFixed(1)}px) perspective(${(lay.vw * 1.4).toFixed(0)}px)` +
            ` rotateY(${(-o * 62).toFixed(2)}deg) scale(${(1 - 0.06 * ao).toFixed(4)}) translate(${(-bx).toFixed(1)}px,${(-by).toFixed(1)}px)`;
        }
        node.style.transform =
          `translate3d(${(tx + ox).toFixed(2)}px,${ty.toFixed(2)}px,0)${turnT} ` +
          `translate(${P[0]}px,${P[1]}px) scale(${s.toFixed(4)}) translate(${-P[0]}px,${-P[1]}px) ` +
          `translate(${C[0]}px,${C[1]}px) scale(${si.toFixed(4)}) translate(${-C[0]}px,${-C[1]}px)`;
        if (name === 'fg') {
          node.style.opacity = String(1 - smooth(0.08, 0.5, p));
          node.style.filter = p > 0.01 ? `blur(${(p * 18).toFixed(1)}px)` : ao > 0.02 ? `blur(${(ao * 10).toFixed(1)}px)` : '';
        }
        if (name === 'building') node.style.opacity = String(1 - smooth(0.45, 0.95, ao));
      }
      // A band of light crosses the scene during the turn.
      if (sweepRef.current) {
        const sw = sweepRef.current;
        if (sweep < 0) sw.style.opacity = '0';
        else {
          const dir = a.turn?.dir ?? 1;
          sw.style.opacity = String(Math.sin(Math.PI * sweep) * 0.9);
          sw.style.transform = `translateX(${((dir > 0 ? 1 - sweep : sweep) * 160 - 80).toFixed(1)}%)`;
        }
      }
      if (dimRef.current) dimRef.current.style.opacity = String(smooth(0, 0.55, p) * 0.6);
      if (coverRef.current) coverRef.current.style.opacity = String(Math.max(cover, smooth(0.6, 0.98, p)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [manifest, reduced]);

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

  const onPointerMove = (e: RPointerEvent) => {
    const [px, py] = local(e.clientX, e.clientY);
    anim.current.pointer = [(px / L.vw) * 2 - 1, (py / L.vh) * 2 - 1];
    if (e.pointerType !== 'mouse' || busy()) return;
    const f = pickFloor(e.clientX, e.clientY);
    if (f !== hovered) onHover(f);
  };
  const onClick = (e: RMouseEvent) => {
    if (busy()) return;
    const f = pickFloor(e.clientX, e.clientY);
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || L.mobile;
    if (f === null) {
      onHover(null);
      lastTap.current = null;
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
  const roofLevel = floorCount < photoTop ? floorCount + 0.32 : null;
  const levelLine = (f: (typeof faces)[number], level: number) => floorQuad(f, level).slice(0, 2);
  let buildingClip: string | undefined;
  if (roofLevel !== null) {
    const b = manifest.building;
    const pct = ([x, y]: Point) =>
      `${(((x / el.width - b.x) / b.w) * 100).toFixed(3)}% ${(((y / el.width - b.y) / b.h) * 100).toFixed(3)}%`;
    const pts = [...faces].sort((p, q) => p.quad[0][0] - q.quad[0][0]).flatMap((f) => levelLine(f, roofLevel));
    const first = pct(pts[0]).split(' ')[1];
    const last = pct(pts[pts.length - 1]).split(' ')[1];
    buildingClip = `polygon(0% 100%, 0% ${first}, ${pts.map(pct).join(', ')}, 100% ${last}, 100% 100%)`;
  }
  const shadeTop = roofLevel ?? floorCount + 1;
  const summary = hovered !== null ? floorSummary(project, tower.id, hovered) : null;

  // Card anchor: right end of the floor band, on screen.
  let card: { x: number; y: number; lx: number; ly: number } | null = null;
  if (bands.length && !L.mobile) {
    const pts = bands.flat();
    const right = pts.reduce((m, p) => (p[0] > m[0] ? p : m));
    const ys = pts.filter((p) => p[0] > right[0] - 400).map((p) => p[1]);
    const [lx, ly] = toScreen([right[0], (Math.min(...ys) + Math.max(...ys)) / 2]);
    card = { lx, ly, x: lx + Math.max(56, L.F * 0.05), y: ly };
  }

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 overflow-hidden bg-ink-900 select-none"
      style={{ cursor: hovered !== null && !zooming ? 'pointer' : 'default' }}
      onPointerMove={onPointerMove}
      onPointerLeave={(e) => e.pointerType === 'mouse' && !zooming && onHover(null)}
      onClick={onClick}
    >
      {/* ---- Sky ---- */}
      <div ref={(n) => void (layerRefs.current.sky = n)} className="absolute inset-0 origin-top-left will-change-transform" style={{ isolation: 'isolate' }}>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(#8fb0d6, #b9cbe0)' }} />
        <div className="absolute inset-0" style={fade(night, { background: 'linear-gradient(#03081a, #0a1533 55%, #1a2550)' })} />
        <div style={rectStyle(manifest.sky, L)}>
          <img src={url(manifest.sky.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].sky, transition: 'filter 1.2s ease' }} />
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
        <div style={{ ...rectStyle(manifest.building, L), clipPath: buildingClip }}>
          <img src={url(manifest.building.file)} alt={`${project.name} ${tower.name}`} draggable={false} className="size-full" style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }} />
          {roofLevel !== null && (
            <svg
              viewBox={`${manifest.building.x * el.width} ${manifest.building.y * el.width} ${manifest.building.w * el.width} ${manifest.building.h * el.width}`}
              preserveAspectRatio="none"
              className="absolute inset-0 size-full"
              style={{ filter: GRADE[time].building, transition: 'filter 1.2s ease' }}
            >
              {faces.map((f, i) => {
                const lit = f.facing === 'right';
                const base = levelLine(f, floorCount + 0.02);
                const top = levelLine(f, roofLevel);
                const shadow = levelLine(f, floorCount - 0.06);
                return (
                  <g key={i}>
                    <polygon points={polygonPoints([shadow[0], shadow[1], base[1], base[0]])} fill="rgba(30,32,38,.55)" />
                    <polygon points={polygonPoints([top[0], top[1], base[1], base[0]])} fill={lit ? '#e9e8e3' : '#c9cac7'} />
                    <polygon points={polygonPoints([top[0], top[1], levelLine(f, roofLevel - 0.05)[1], levelLine(f, roofLevel - 0.05)[0]])} fill={lit ? '#f7f6f2' : '#dcdcd8'} />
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
        </div>

        {/* Face shading for the evening sun. */}
        <svg viewBox={`0 0 ${el.width} ${el.height}`} style={{ ...frameStyle, ...fade(evening), mixBlendMode: 'multiply', pointerEvents: 'none' }}>
          {faces
            .filter((f) => f.facing === 'left')
            .map((f, i) => {
              const top = floorQuad(f, shadeTop);
              const bottom = floorQuad(f, 0);
              return <polygon key={i} points={polygonPoints([top[0], top[1], bottom[2], bottom[3]])} fill="rgba(120,100,170,.34)" />;
            })}
        </svg>

        {/* Floor highlight (under the trees) and focus dimming for the fly-in. */}
        <svg viewBox={`0 0 ${el.width} ${el.height}`} style={{ ...frameStyle, pointerEvents: 'none', overflow: 'visible' }}>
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

        {card && summary && !zooming && <FloorCard summary={summary} anchor={[card.lx + 8, card.ly]} at={[card.x, card.y]} />}
      </div>

      {/* ---- Foreground ---- */}
      <div ref={(n) => void (layerRefs.current.fg = n)} className="absolute inset-0 origin-top-left will-change-transform" style={{ isolation: 'isolate' }}>
        <div style={rectStyle(manifest.fg, L)}>
          <img src={url(manifest.fg.file)} alt="" draggable={false} className="size-full" style={{ filter: GRADE[time].fg, transition: 'filter 1.2s ease' }} />
        </div>
        {L.Y0 + L.F < L.vh && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0"
            style={{ top: L.Y0 + L.F - 60, background: 'linear-gradient(to bottom, transparent, #0a0f1c 60px)' }}
          />
        )}
        {manifest.lamps.map(([x, y], i) => (
          <div
            key={i}
            className="pointer-events-none absolute -translate-1/2 rounded-full"
            style={fade(night, {
              left: L.X0 + x * L.F,
              top: L.Y0 + y * L.F,
              width: L.F * (i === 0 ? 0.11 : 0.07),
              height: L.F * (i === 0 ? 0.11 : 0.07),
              mixBlendMode: 'screen',
              background: 'radial-gradient(circle, rgba(255,214,150,.95) 0%, rgba(255,180,100,.35) 18%, rgba(255,160,90,.08) 45%, transparent 70%)',
              transitionDelay: night ? '0.9s' : '0s',
            })}
          />
        ))}
      </div>

      {/* Light sweep for the tower turn. */}
      <div
        ref={sweepRef}
        className="pointer-events-none absolute inset-y-0 -left-1/4 w-[150%]"
        style={{
          opacity: 0,
          mixBlendMode: 'screen',
          background: 'linear-gradient(100deg, transparent 30%, rgba(255,236,205,.0) 38%, rgba(255,236,205,.38) 50%, rgba(255,236,205,0) 62%, transparent 70%)',
        }}
      />

      {/* ---- Atmosphere: haze, vignette, film grain ---- */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 55% 45%, transparent 55%, rgba(5,8,18,.55))' }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4" style={{ background: 'linear-gradient(to top, rgba(7,11,21,.55), transparent)' }} />
      <div className="grain pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay" />
      <div ref={coverRef} className="pointer-events-none absolute inset-0 bg-ink-900" style={{ opacity: 1 }} />
    </div>
  );
});

export type { HeroManifest };
