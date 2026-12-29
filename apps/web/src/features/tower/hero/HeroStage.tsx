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
import { Elevator } from '@lucasmarkes/hairline/react';
import type { Levels } from '../LevelScale';
import { FloorCard } from './FloorCard';
import { extent, floorCentre, floorEnd, pick, project as see, TIMES, toWorld, type Pose, type Vec3 } from './scene';
import { useHeroAssets, type LayerRect } from './useHeroAssets';

/**
 * The front page: both towers in 3D (see towerGL.ts) between the sky and the gardens of the
 * developer's render. The camera drifts round the building, leans in on the floor you point at,
 * and flies into the one you click.
 */

export interface HeroHandle {
  zoomTo: (floor: number) => void;
  /**
   * Turn the camera round the estate to another view, the short way round (so going
   * back retraces the way you came). onSwap() runs when the move ends; make that view
   * the active one there.
   */
  turn: (toView: number, onSwap: () => void) => void;
  /** Where the tower in view stands on the stage (px), once known: for the opening's door tag. */
  frame: () => { x: number; roof: number; foot: number; width: number } | null;
  /** The door opens: the camera comes round to its place. */
  open: () => void;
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
  /** Seen on the door tag of the opening (opening/Opening.tsx): the camera waits until open(). */
  behindDoor?: boolean;
  /** The pictures are in (or have failed: then the stage says so). */
  onReady?: () => void;
  /** Phones: space kept clear above the roof for the header and controls, px. */
  mobileTop?: number;
  /** Width the page's sheet covers on the left (px): the towers stand clear of it. 0 on phones, where it lies along the bottom. */
  inset: number;
  /** The phone's arrangement: the tower between the header and the sheet below. */
  compact: boolean;
  /** No floating card (the floor is being picked elsewhere on the page). */
  quiet?: boolean;
  /** Where the floors fall on the page, whenever that changes. */
  onLevels?: (levels: Levels | null) => void;
  /** Camera angles round the estate, and the one we're at; `tower` is that view's tower. */
  views: EstateView[];
  viewIndex: number;
  /** Another tower of the estate was clicked. */
  onTowerClick?: () => void;
  /** A click on neither a floor nor another tower. */
  onEmptyClick?: () => void;
}

/**
 * How far the view leans in on a hovered floor (the floors are small on a 40-storey tower).
 * Every layer leans the same, so the trees never slide off the ground behind them.
 */
const HOVER_ZOOM = 1.22;

/** How far the camera moves with the pointer, metres each way (the towers are some 220 m off). */
const ORBIT = { x: 19, z: 4.5 };
/** Trees shift against the camera's move and the sky a little with it: px per metre, per 1000 px of frame. */
const DRIFT = { sky: 0.3, fg: -0.8 };

/** Phones: how much of the stage a floor's details take along the bottom, px. Floors lower than that are lifted clear. */
const DETAILS = 300;

/** Going between towers: seconds, the extra swing on the way, and how far round it ends up (metres). */
const TURN_S = 1.6;
const TURN_SWING = 24;
const TURN_REST = 12;

/** The tower you're not looking at is a touch out of focus: its blur, frame px. */
const SOFT = 1.9;

const FLY_IN_S = 1.9;
const FLY_OUT_S = 1.7;
const INTRO_S = 3;
/** The opening still glides to a stop after this much of it, but floors can be picked. */
const INTRO_FREE = 0.45;
/** Of the fly-in's enlargement, how much is the camera really travelling (the rest is its lens). */
const TRAVEL = 0.55;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface Layout {
  vw: number;
  vh: number;
  /** Frame (square render) size and top-left, px. */
  F: number;
  X0: number;
  Y0: number;
  mobile: boolean;
}

/** Width the scale of levels takes beside the sheet, px. */
const SCALE = 84;

/** Fits the render to the stage (vw × vh is the stage's own size, not the window's). */
function computeLayout(
  vw: number,
  vh: number,
  { roof, width, centre }: { roof: number; width: number; centre: number },
  mobileTop: number,
  mobile: boolean,
  inset: number,
): Layout {
  if (mobile) {
    // Phones: the tower sits between the header and the bottom card.
    const bottom = vh - 120;
    const F = Math.min((bottom - mobileTop) / (1 - roof), (0.68 * vw) / width);
    return { vw, vh, F, X0: vw / 2 - centre * F, Y0: bottom - F, mobile };
  }
  // Towers close: roof just under the header, and the bottom edge just past the road, so the
  // trees in front take a thin strip and the towers fill the height.
  const top = 92;
  const ground = 0.88;
  const room = vw - inset;
  const F = Math.min((vh - top) / (ground - roof), (0.62 * room) / width);
  // The tower stands in the middle of the page; on narrow ones, just clear of the scale of levels.
  const middle = Math.max(vw / 2, inset + SCALE + (width * F) / 2);
  return { vw, vh, F, X0: middle - centre * F, Y0: vh - ground * F, mobile };
}

const rectStyle = (r: LayerRect, L: Layout, k = 1): CSSProperties => ({
  position: 'absolute',
  left: (L.X0 + r.x * L.F) * k,
  top: (L.Y0 + r.y * L.F) * k,
  width: r.w * L.F * k,
  height: r.h * L.F * k,
  maxWidth: 'none',
});

/** Enlarge a view about a stage point. */
const enlarge = (p: Pose, [ox, oy]: Point, s: number) => {
  p.m *= s;
  p.px = ox + s * (p.px - ox);
  p.py = oy + s * (p.py - oy);
};

/** The gardens are laid out this much larger and scaled back, so leaning in keeps them sharp. */
const FG_K = 1.25;

interface Flight {
  floor: number;
  /** The point flown to, and the stage point that stays put meanwhile. */
  T: Vec3;
  O: Point;
  /** How much larger the floor gets. */
  Z: number;
  from: number;
  to: number;
  t: number;
  dur: number;
  done?: () => void;
}

export const HeroStage = forwardRef<HeroHandle, Props>(function HeroStage(
  { project, tower, time, hovered, onHover, onEnterFloor, onZoomStart, onZoomEnd, returnFrom, behindDoor = false, onReady, mobileTop = 84, inset, compact, quiet = false, onLevels, views, viewIndex, onTowerClick, onEmptyClick },
  ref,
) {
  const assets = tower.elevation.assets;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moving = useRef<() => boolean>(() => false);
  const { data, shown, error, flat, gl } = useHeroAssets(assets, time, canvasRef, moving);
  const ready = shown !== null;
  const estate = data?.estate;
  const towers = project.towers;
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  // The stage fills its parent; measure that, not the window.
  const [size, setSize] = useState(() => ({ vw: window.innerWidth, vh: window.innerHeight }));
  const rootEl = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const rootRef = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    rootEl.current = node;
    if (!node) return;
    const measure = () => {
      // (Its own size, whatever it is scaled to on the opening's tag.)
      const [vw, vh] = [node.offsetWidth, node.offsetHeight];
      if (vw && vh) setSize((s) => (s.vw === vw && s.vh === vh ? s : { vw, vh }));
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

  // Every view frames the first tower's way, so nothing jumps when the camera arrives at another.
  const L = useMemo(
    () => computeLayout(size.vw, size.vh, estate ? extent(estate, towers[0].id) : { roof: 0.12, width: 0.26, centre: 0.35 }, mobileTop, compact, inset),
    [size, estate, towers, mobileTop, compact, inset],
  );
  const layoutRef = useRef(L);
  layoutRef.current = L;

  /** Where each view's tower stands in the render, right of the first one (frame widths). */
  const pans = useMemo(
    () => views.map((v) => (estate ? extent(estate, v.towerId).centre - extent(estate, towers[0].id).centre : 0)),
    [estate, views, towers],
  );
  /** The view with the camera at rest. */
  const restPose = useCallback(
    (lay: Layout, pan: number): Pose => {
      const c = estate!.camera;
      const m = lay.F / c.frame;
      return { x: 0, y: 0, z: c.eye, m, px: lay.X0 - pan * lay.F + c.cx * m, py: lay.Y0 + c.horizon * m };
    },
    [estate],
  );

  // The height of each floor on the page, for the scale of levels beside the page's words.
  const levels = useMemo<Levels | null>(() => {
    if (!estate || !ready || L.mobile) return null;
    const own = estate.towers[tower.id];
    const pose = restPose(L, pans[viewIndex]);
    return { ys: Array.from({ length: own.floors }, (_, i) => see(estate, pose, toWorld(estate, own, own.left, own.setback, floorCentre(estate, own, i + 1)[2]))[1]), at: inset };
  }, [estate, ready, L, tower.id, viewIndex, pans, restPose, inset]);
  useEffect(() => onLevels?.(levels), [levels, onLevels]);

  // ---------- animation state, driven by one rAF loop ----------
  const skyRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<HTMLDivElement>(null);
  const flatRef = useRef<HTMLDivElement>(null);
  /** The floating card's layer: above everything, leaning in with the view. */
  const cardRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const anim = useRef({
    clock: 0,
    pointer: [0, 0] as Point,
    smoothed: [0, 0] as Point,
    intro: { t: 0, active: false, /** Waiting for the door to open. */ held: false },
    flight: null as Flight | null,
    turn: null as null | { t: number; dur: number; from: number; to: number; onSwap?: () => void },
    /** Lean-in on the hovered floor: scale, the stage point it is about, and how far the view is lifted (px). */
    lean: { s: 1, O: [0, 0] as Point, lift: 0 },
    /** The lit band: bottom (m) and strength. */
    band: { z: 0, k: 0 },
    time: { from: time, to: time, t: 1 },
    /** The view as last drawn, for telling what is under the pointer. */
    pose: null as Pose | null,
  });
  /** This stage came in by the door: no fade from dark. */
  const doorRef = useRef(behindDoor);
  const state = useRef({ viewIndex, hovered, tower, shown });
  state.current = { viewIndex, hovered, tower, shown };
  moving.current = () => {
    const a = anim.current;
    return Boolean(a.flight || a.turn || a.intro.active);
  };

  const opening = () => anim.current.intro.active && anim.current.intro.t < INTRO_FREE;

  const [zooming, setZooming] = useState(false);
  const [turning, setTurning] = useState(false);

  /** Set off from how the view stands now, towards (or away from) a floor. */
  const fly = useCallback(
    (floor: number, from: number, to: number, done: () => void) => {
      const lay = layoutRef.current;
      const t = estate!.towers[tower.id];
      const T = floorCentre(estate!, t, floor);
      const a = anim.current;
      const pose = restPose(lay, pans[viewIndex]);
      enlarge(pose, a.lean.O, a.lean.s);
      pose.py += a.lean.lift;
      const S = see(estate!, pose, T);
      const across = see(estate!, pose, floorEnd(estate!, t, floor))[0] - see(estate!, pose, toWorld(estate!, t, t.left, t.setback, T[2]))[0];
      const Z = reduced ? 1.5 : Math.min(5 / a.lean.s, Math.max(2.2, ((lay.mobile ? 1.3 : 0.92) * lay.vw) / across));
      // Enlarging about this point brings the floor to the middle of the stage.
      const O: Point = [(Z * S[0] - lay.vw / 2) / (Z - 1), (Z * S[1] - lay.vh / 2) / (Z - 1)];
      a.flight = { floor, T, O, Z, from, to, t: 0, dur: reduced ? 0.5 : to > from ? FLY_IN_S : FLY_OUT_S, done };
    },
    [estate, tower.id, viewIndex, pans, restPose, reduced],
  );

  const zoomTo = useCallback(
    (floor: number) => {
      const a = anim.current;
      if (a.flight || a.turn || opening() || !ready) return;
      onHover(floor);
      setZooming(true);
      onZoomStart?.();
      fly(floor, 0, 1, () => onEnterFloor(floor));
    },
    [ready, onHover, onZoomStart, onEnterFloor, fly],
  );
  const turn = useCallback(
    (to: number, onSwap: () => void) => {
      const a = anim.current;
      if (a.flight || a.turn || !ready || to === viewIndex) return;
      onHover(null);
      setTurning(true);
      a.turn = { t: 0, dur: TURN_S * (reduced ? 0.5 : 1), from: viewIndex, to, onSwap };
    },
    [ready, onHover, reduced, viewIndex],
  );
  const frame = useCallback(() => {
    const lay = layoutRef.current;
    if (!estate || !ready) return null;
    const own = extent(estate, tower.id);
    return {
      x: lay.X0 + extent(estate, towers[0].id).centre * lay.F,
      roof: lay.Y0 + own.roof * lay.F,
      foot: lay.mobile ? lay.Y0 + lay.F - 74 : lay.vh,
      width: own.width * lay.F,
    };
  }, [estate, ready, tower.id, towers]);
  const open = useCallback(() => {
    anim.current.intro.held = false;
  }, []);
  useImperativeHandle(ref, () => ({ zoomTo, turn, frame, open }), [zoomTo, turn, frame, open]);
  useEffect(() => {
    if (ready || error) onReady?.();
  }, [ready, error, onReady]);

  // Intro, or pull back out of the floor we came from.
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    if (returnFrom) {
      onHover(returnFrom);
      fly(returnFrom, 1, 0, () => {
        anim.current.flight = null;
        setZooming(false);
        onZoomEnd?.();
      });
      setZooming(true);
    } else {
      anim.current.intro = { t: 0, active: !reduced, held: behindDoor };
    }
  }, [ready, returnFrom, behindDoor, fly, onHover, onZoomEnd, reduced]);

  useEffect(() => {
    if (!ready || !estate) return;
    const pivots = views.map((v) => {
      const t = estate.towers[v.towerId];
      return toWorld(estate, t, t.front / 2, t.setback / 2, 0);
    });
    let raf = 0;
    let last = performance.now();
    let asked = '';
    let woken = last;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // (NavBar.tsx: a panel lies over all of it.)
      if (document.documentElement.classList.contains('covered')) return;
      const a = anim.current;
      const lay = layoutRef.current;
      const st = state.current;
      // Left alone, the view only drifts: thirty pictures a second are plenty, and the computer stays cool.
      const ask = `${a.pointer} ${st.viewIndex} ${st.hovered} ${st.shown} ${lay.vw} ${lay.vh}`;
      if (ask !== asked || a.turn || a.flight || a.intro.active) [asked, woken] = [ask, now];
      if (now - woken > 1800 && now - last < 30) return;
      // A slow frame moves things on by one frame's worth, never by a jump.
      const dt = Math.min(0.04, Math.max(0, (now - last) / 1000));
      last = now;
      a.clock += dt;
      const C: Point = [lay.vw / 2, lay.vh / 2];
      const toward = (rate: number) => 1 - Math.exp(-rate * dt);

      // ---- Where the camera is: following the pointer, with a slow drift so it never sits still.
      const calm = reduced ? 0 : 1;
      const wander: Point = [Math.sin(a.clock / 5.5) * 0.3 * calm, Math.sin(a.clock / 7.5 + 1) * 0.25 * calm];
      const keen = toward(3.2);
      a.smoothed[0] += ((reduced ? 0 : a.pointer[0]) + wander[0] - a.smoothed[0]) * keen;
      a.smoothed[1] += ((reduced ? 0 : a.pointer[1]) + wander[1] - a.smoothed[1]) * keen;

      let pan = pans[st.viewIndex];
      let around = pan ? TURN_REST : 0;
      let swing = 0;
      let pivot = pivots[st.viewIndex];
      // How much each tower is the one in view, 0-1: the focus passes over as the camera turns.
      const focus: Record<string, number> = { [views[st.viewIndex].towerId]: 1 };
      if (a.turn) {
        const tr = a.turn;
        tr.t = Math.min(1, tr.t + dt / tr.dur);
        const e = tr.t * tr.t * tr.t * (tr.t * (6 * tr.t - 15) + 10);
        pan = mix(pans[tr.from], pans[tr.to], e);
        around = mix(pans[tr.from] ? TURN_REST : 0, pans[tr.to] ? TURN_REST : 0, e);
        focus[views[tr.from].towerId] = 1 - e;
        focus[views[tr.to].towerId] = e;
        swing = Math.sin(Math.PI * e) * TURN_SWING * Math.sign(pans[tr.to] - pans[tr.from]) * calm;
        const [p, q] = [pivots[tr.from], pivots[tr.to]];
        pivot = [mix(p[0], q[0], e), mix(p[1], q[1], e), 0];
        // Holds the last pose until the page has made the new view active.
        if (tr.t >= 1) {
          if (tr.onSwap) {
            const swap = tr.onSwap;
            tr.onSwap = undefined;
            swap();
          }
          if (st.viewIndex === tr.to) {
            a.turn = null;
            setTurning(false);
          }
        }
      }

      // ---- The opening: the camera comes round from the left and settles.
      let q = 0;
      let cover = 0;
      if (a.intro.active) {
        if (!a.intro.held) a.intro.t = Math.min(1, a.intro.t + dt / INTRO_S);
        q = Math.pow(1 - a.intro.t, 3);
        cover = doorRef.current ? 0 : 1 - smooth(0, 0.3, a.intro.t);
        if (a.intro.t >= 1) a.intro.active = false;
      }

      // ---- The flight into a floor, or back out.
      const f = a.flight;
      let p = 0;
      if (f) {
        f.t = Math.min(1, f.t + dt / f.dur);
        p = mix(f.from, f.to, smooth(0, 1, f.t));
        cover = Math.max(cover, f.to > f.from ? smooth(0.74, 1, f.t) : 1 - smooth(0, 0.3, f.t));
      }
      const z = f ? Math.pow(f.Z, p) : 1;

      const loose = 1 - p;
      const live = (a.smoothed[0] * ORBIT.x + swing) * loose - 42 * q;
      const dx = live + around;
      const dz = -a.smoothed[1] * ORBIT.z * loose + 5 * q;

      // The camera moves; its lens shifts so the building stays in its place and only turns.
      const pose = restPose(lay, pan);
      const k = (pose.m * estate.camera.focal) / pivot[1];
      pose.x += dx;
      pose.z += dz;
      pose.px += k * dx;
      pose.py -= k * dz;
      enlarge(pose, C, 1 + 0.09 * q);

      // ---- Lean in on the hovered floor, and back out when nothing is hovered. A flight sets
      // off from wherever the lean has got to.
      const own = estate.towers[st.tower.id];
      const lean = a.lean;
      const at = st.hovered !== null && st.hovered <= own.floors && !a.turn && !opening() && !reduced
        ? see(estate, restPose(lay, pan), floorCentre(estate, own, st.hovered))
        : null;
      if (!f) {
        if (at && lean.s < 1.002) lean.O = [at[0], at[1]];
        else if (at) {
          const g = toward(6);
          lean.O[0] += (at[0] - lean.O[0]) * g;
          lean.O[1] += (at[1] - lean.O[1]) * g;
        }
        const want = at ? HOVER_ZOOM : 1;
        lean.s += (want - lean.s) * toward(4.6);
        if (Math.abs(lean.s - want) < 0.0004) lean.s = want;
        const lift = at && lay.mobile ? Math.min(0, lay.vh - DETAILS - 40 - at[1]) : 0;
        lean.lift += (lift - lean.lift) * toward(4.6);
      }
      enlarge(pose, lean.O, lean.s);
      pose.py += lean.lift;

      if (f) {
        const S = see(estate, pose, f.T);
        const D = Math.pow(z, TRAVEL);
        const ahead = f.T[1] - pose.y;
        // Travel along the line to the floor, coming round to face it and rising a little.
        pose.x = f.T[0] + (pose.x - f.T[0]) / D + (reduced ? 0 : (ahead / D) * 0.13 * p);
        pose.z = f.T[2] + ((pose.z - f.T[2]) / D) * (1 - 0.28 * p);
        pose.y = f.T[1] - ahead / D;
        pose.m *= z / D;
        const now2 = see(estate, pose, f.T);
        pose.px += f.O[0] + z * (S[0] - f.O[0]) - now2[0];
        pose.py += f.O[1] + z * (S[1] - f.O[1]) - now2[1];
      }
      a.pose = pose;

      // ---- The lit floor glides from storey to storey.
      const band = a.band;
      const goal = st.hovered !== null ? (st.hovered - 1) * estate.storey + 0.09 : null;
      if (goal !== null) band.z = band.k < 0.05 ? goal : band.z + (goal - band.z) * toward(20);
      band.k += ((goal !== null && !a.turn ? 1 : 0) - band.k) * toward(11);

      // ---- Time of day.
      const tm = a.time;
      if (st.shown && st.shown !== tm.to) a.time = { from: tm.t > 0.5 ? tm.to : tm.from, to: st.shown, t: 0 };
      else if (tm.t < 1) tm.t = Math.min(1, tm.t + dt / 1.2);

      if (gl.current) {
        gl.current.resize(lay.vw, lay.vh, Math.min(2, window.devicePixelRatio || 1));
        gl.current.draw(pose, a.time.from, a.time.to, smooth(0, 1, a.time.t), {
          tower: st.tower.id,
          band: [band.z, band.z + estate.storey, band.k],
          dim: smooth(0, 0.6, p) * 0.75,
          garden: 1 - smooth(0.2, 0.6, p),
          soft: (id) => (1 - (focus[id] ?? 0)) * SOFT * pose.m,
        });
      }

      // ---- The sky and the gardens: flat pictures, moved by less and by more.
      const layer = (node: HTMLDivElement | null, zoom: number, intro: number, sx: number, sy: number, unit = 1) => {
        if (!node) return;
        const i = 1 + intro * q;
        let s = i;
        let x = C[0] * (1 - i) + sx * i;
        let y = C[1] * (1 - i) + sy * i;
        for (const [O, by, lift] of [[lean.O, lean.s, lean.lift], [f ? f.O : C, Math.pow(z, zoom), 0]] as [Point, number, number][]) {
          s *= by;
          x = O[0] + by * (x - O[0]);
          y = O[1] + by * (y - O[1]) + lift;
        }
        node.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${(s / unit).toFixed(5)})`;
      };
      const per = lay.F / 1000;
      const cloud = Math.sin(a.clock / 40) * lay.F * 0.012 * calm;
      layer(skyRef.current, 0.3, 0.03, -pan * lay.F + live * DRIFT.sky * per + cloud, dz * 0.4 * per);
      layer(fgRef.current, 1.2, 0.13, -pan * lay.F + live * DRIFT.fg * per, dz * 1.3 * per, FG_K);
      layer(flatRef.current, 1, 0.09, -pan * lay.F, 0);
      if (cardRef.current) {
        layer(cardRef.current, 1, 0, 0, 0);
        cardRef.current.style.setProperty('--unlean', (1 / lean.s).toFixed(4));
      }
      if (fgRef.current) fgRef.current.style.opacity = String(1 - smooth(0.2, 0.6, p));
      if (shadeRef.current) shadeRef.current.style.opacity = String(smooth(0, 0.6, p) * 0.5);
      if (coverRef.current) coverRef.current.style.opacity = cover.toFixed(3);

      if (f && f.t >= 1 && f.done) {
        const done = f.done;
        f.done = undefined;
        done();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, estate, reduced, views, pans, restPose, gl]);

  // ---------- pointer → floor ----------
  const lastTap = useRef<number | null>(null);
  const pickFloor = (at: Point) => {
    const pose = anim.current.pose;
    return (estate && pose && pick(estate, tower.id, pose, at)) || null;
  };
  const busy = () => zooming || turning || opening();
  /** Is this stage point on one of the other towers in view? */
  const onOtherTower = (at: Point) => {
    const pose = anim.current.pose;
    return Boolean(estate && pose) && towers.some((t) => t.id !== tower.id && pick(estate!, t.id, pose!, at) !== null);
  };
  const [overBack, setOverBack] = useState(false);

  const onPointerMove = (e: RPointerEvent) => {
    const at = local(e.clientX, e.clientY);
    if (e.pointerType !== 'mouse') return;
    anim.current.pointer = [(at[0] / L.vw) * 2 - 1, (at[1] / L.vh) * 2 - 1];
    if (busy()) return;
    const f = pickFloor(at);
    if (f !== hovered) onHover(f);
    const back = f === null && onOtherTower(at);
    if (back !== overBack) setOverBack(back);
  };
  const onClick = (e: RMouseEvent) => {
    if (busy()) return;
    const at = local(e.clientX, e.clientY);
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || L.mobile;
    // With a mouse, open the floor that is lit and named on screen: picking afresh from the
    // click point, while the view still leans in, can land on the floor next to it.
    const f = !touch && hovered !== null ? hovered : pickFloor(at);
    if (f === null) {
      onHover(null);
      lastTap.current = null;
      if (onOtherTower(at)) onTowerClick?.();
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
  if (error && !ready) {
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

  const summary = hovered !== null && !quiet ? floorSummary(project, tower.id, hovered) : null;
  // The floating card, tied to the right end of its floor.
  let card: { x: number; y: number; lx: number; ly: number; small: boolean } | null = null;
  if (ready && estate && hovered !== null && !L.mobile && estate.towers[tower.id].floors >= hovered) {
    const rest = restPose(L, pans[viewIndex]);
    const own = estate.towers[tower.id];
    const [lx, ly] = see(estate, rest, floorEnd(estate, own, hovered));
    card = { lx, ly, x: lx + 30, y: ly, small: false };
    // Kept clear of the tower arrow (right edge, mid-height), the links at the top and the bottom
    // edge. Worked out on screen, with the lean-in applied, then taken back into the leaning layer.
    const O = see(estate, rest, floorCentre(estate, own, hovered));
    const k = reduced ? 1 : HOVER_ZOOM;
    const half = 58;
    const left = O[0] + k * (card.x - O[0]);
    card.small = left + 304 > L.vw - 16;
    const right = left + (card.small ? 190 : 304);
    const sy = O[1] + k * (card.y - O[1]);
    let to = Math.max(88 + half, Math.min(L.vh - 40 - half, sy));
    const [top, bottom] = [L.vh / 2 - 40, L.vh / 2 + 40];
    if (right > L.vw - 160 && to + half > top && to - half < bottom) to = to < L.vh / 2 ? top - half : bottom + half;
    card.y = O[1] + (to - O[1]) / k;
  }

  // The sky must reach both sides of the page at every view: widened about the horizon if it falls short.
  const skyFit = (): CSSProperties | undefined => {
    if (!data || !estate) return undefined;
    if (L.mobile) return L.Y0 > 0 ? { transform: `scale(${((L.Y0 + L.F) / L.F).toFixed(4)})`, transformOrigin: `50% ${L.Y0 + L.F}px` } : undefined;
    const { x, w } = data.manifest.sky;
    const mid = L.vw / 2;
    const spare = 40;
    const need = Math.max(1, (mid + spare) / (mid - (L.X0 + x * L.F)), (mid + spare + Math.max(...pans) * L.F) / (L.X0 + (x + w) * L.F - mid));
    return need > 1 ? { transform: `scale(${need.toFixed(4)})`, transformOrigin: `${mid}px ${L.Y0 + (estate.camera.horizon / estate.camera.frame) * L.F}px` } : undefined;
  };

  const moves = 'absolute inset-0 origin-top-left will-change-transform';
  /** One layer of the scenery at each time of day, the one on show faded in over the others. */
  const pictures = (name: string, style: CSSProperties) =>
    TIMES.map((t) => (
      <img
        key={t}
        src={`${assets}/${name}-${t}.webp`}
        alt=""
        draggable={false}
        loading={t === shown ? 'eager' : 'lazy'}
        style={{ ...style, opacity: t === shown ? 1 : 0, transition: 'opacity 1.2s ease' }}
      />
    ));

  return (
    <div
      ref={rootRef}
      role="img"
      aria-label={`${project.name}: ${tower.name}, ${tower.floors.length} floors`}
      className={`absolute inset-0 select-none ${behindDoor ? '' : 'overflow-hidden bg-ink-900'}`}
      style={{ opacity: behindDoor ? 'var(--in)' : undefined, cursor: (hovered !== null || overBack) && !zooming && !turning ? 'pointer' : 'default' }}
      onPointerMove={onPointerMove}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        anim.current.pointer = [0, 0];
        if (!zooming) onHover(null);
      }}
      onClick={onClick}
    >
      {ready && data && (
        <>
          <div ref={skyRef} className={moves}>
            <div className="absolute inset-0" style={skyFit()}>
              {pictures('sky', rectStyle(data.manifest.sky, L))}
              {/* On the door tag there is more sky to see than the page has: it goes on, mirrored. */}
              {behindDoor && <img src={`${assets}/sky-${shown}.webp`} alt="" draggable={false} style={{ ...rectStyle({ ...data.manifest.sky, y: data.manifest.sky.y - data.manifest.sky.h }, L), transform: 'scaleY(-1)' }} />}
            </div>
          </div>
          <div ref={shadeRef} className="pointer-events-none absolute inset-0 bg-[#060a14] opacity-0" />
        </>
      )}

      {/* The towers. Without WebGL, the renders as they are. */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 size-full" style={{ display: flat ? 'none' : undefined }} />
      {flat && ready && estate && (
        <div ref={flatRef} className={moves}>
          {Object.entries(estate.towers).map(([id, t]) => {
            const [x0, y0, x1, y1] = t.crop.map((v) => v / estate.camera.frame);
            return <img key={id} src={`${assets}/${id}-${shown}-s.webp`} alt="" draggable={false} style={{ ...rectStyle({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, L), filter: id === tower.id ? undefined : 'blur(1px)' }} />;
          })}
        </div>
      )}

      {ready && data && (
        <>
          <div ref={fgRef} className={`${moves} pointer-events-none`}>
            {pictures('fg', {
              ...rectStyle(data.manifest.fg, L, FG_K),
              // Fade the far ends of the widened strip.
              maskImage: 'linear-gradient(to right, transparent, black 8%, black 92%, transparent)',
            })}
          </div>

          {/* Phones: ground fades into the page below the picture (fixed, so the camera move can't open a gap). */}
          {L.Y0 + L.F < L.vh && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0"
              style={{ top: L.Y0 + L.F - 70, background: 'linear-gradient(to bottom, transparent, #0a0f1c 60px)' }}
            />
          )}

          {/* The floor's details: always on top, never behind a tower or the trees. */}
          <div ref={cardRef} className="pointer-events-none absolute inset-0 z-10 origin-top-left">
            {card && summary && !zooming && <FloorCard summary={summary} anchor={[card.lx + 4, card.ly]} at={[card.x, card.y]} small={card.small} />}
          </div>

          {/* Atmosphere: vignette and film grain. */}
          <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 55% 45%, transparent 55%, rgba(5,8,18,.5))' }} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4" style={{ background: 'linear-gradient(to top, rgba(7,11,21,.5), transparent)' }} />
          <div className="grain pointer-events-none absolute inset-0 opacity-[0.06] mix-blend-overlay" />
        </>
      )}
      <div ref={coverRef} className="pointer-events-none absolute inset-0 bg-ink-900" style={{ opacity: doorRef.current ? 0 : undefined }} />

      {!ready && !behindDoor && (
        <div className="absolute inset-0 grid place-items-center" style={{ paddingLeft: inset }}>
          <div className="text-center">
            <Elevator play theme="dark" className="w-60" label={`${project.name} is loading`} style={{ '--hairline-plate': 'var(--color-ink-900)' } as CSSProperties} />
          </div>
        </div>
      )}
    </div>
  );
});
