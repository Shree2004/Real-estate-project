import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { along, frame, look, measure, type AreaData, type Camera, type Pt } from './area';
import { areaGL, type Ink } from './areaGL';
import { PlaceSign } from './signs';

export interface Stop {
  name: string;
  kind: string;
  minutes: number;
}

const TILT = 0.98;
/** The drive to a place: seconds, whatever the distance. */
const DRIVE_S = 2.6;
/** The car waits there this long, then sets off again. */
const REST_S = 2.4;
/** Turning the model towards another place: seconds. */
const MOVE_S = 1.5;
const ease3 = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const ROADS: { w: number; ink: Ink; /** Only from this scale on (px per metre). */ from: number }[] = [
  { w: 2.6, ink: [0.91, 0.77, 0.55, 0.62], from: 0 },
  { w: 2, ink: [0.84, 0.81, 0.77, 0.5], from: 0 },
  { w: 1.4, ink: [0.75, 0.78, 0.86, 0.34], from: 0 },
  { w: 1, ink: [0.67, 0.72, 0.83, 0.26], from: 0.02 },
  { w: 1, ink: [0.67, 0.72, 0.83, 0.24], from: 0.09 },
];
const METRO: Ink = [0.52, 0.7, 1, 0.75];
const COAST: Ink = [0.5, 0.78, 0.93, 0.55];
const GOLD: Ink = [0.94, 0.81, 0.59, 1];

/**
 * The area round the site as a model on a table: roads, parks, water and metro lines, with
 * traffic on the main roads. Pick a place (here or in the list) and the model turns towards it,
 * the way there lights up, and a car drives it. Dragging turns the model.
 */
export function AreaMap({ data, stops, picked, onPick, onDrive, onFail }: { data: AreaData; stops: Stop[]; picked: string | null; onPick: (name: string | null) => void; /** How far the car has got, 0–1. */ onDrive: (t: number) => void; /** The browser can't draw it. */ onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Over the map: the car and the towers. */
  const over = useRef<HTMLCanvasElement>(null);
  const pins = useRef(new Map<string, HTMLButtonElement>());
  const [seen, setSeen] = useState(false);
  const calm = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const ways = useMemo(() => Object.fromEntries(Object.entries(data.places).map(([k, p]) => [k, measure(p.way)])), [data]);
  /** Pins that would cover one another stand on taller stems. */
  const stems = useMemo(() => {
    const out: Record<string, number> = {};
    const done: Pt[] = [];
    for (const s of stops) {
      const p = data.places[s.name]?.at;
      if (!p) continue;
      out[s.name] = done.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1400) ? 58 : 22;
      done.push(p);
    }
    return out;
  }, [data, stops]);
  /** Lamps of cars on the main roads: which road, how far along, how fast. */
  const traffic = useMemo(() => {
    const lines = [...data.roads[0], ...data.roads[1]].map(measure).filter((w) => w.length > 1500);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: 90 }, () => {
      const way = lines[Math.floor(rnd() * lines.length)];
      return { way, m: rnd() * way.length, v: (rnd() < 0.5 ? -1 : 1) * (90 + rnd() * 110) };
    });
  }, [data]);

  const live = useRef({ picked, onDrive, spin: 0, held: null as null | { x: number; spin: number; moved: boolean }, since: 0, cam: null as Camera | null, from: null as Camera | null, gone: 0 });
  live.current.onDrive = onDrive;
  if (live.current.picked !== picked) Object.assign(live.current, { picked, since: 0, spin: 0, gone: 0, from: live.current.cam && { ...live.current.cam } });

  useEffect(() => {
    const map = areaGL(canvas.current!, data);
    if (!map) return onFail();
    const host = box.current!;
    const top = over.current!;
    const g = top.getContext('2d')!;
    let [w, h, dpr] = [0, 0, 1];
    const fit = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      [w, h] = [host.offsetWidth, host.offsetHeight];
      map.size(w, h, dpr);
      top.width = Math.round(w * dpr);
      top.height = Math.round(h * dpr);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(host);
    // Cars coming and going, as spots: x, y twice (a line of no length) and a nought.
    const lamps = [1, -1].map((way) => ({ cars: traffic.filter((t) => Math.sign(t.v) === way), xy: new Float32Array(traffic.length * 5) }));

    let raf = 0;
    let last = performance.now();
    let clock = 0;
    let told = -1;
    let named = 0;
    const face = getComputedStyle(host).fontFamily;
    let framed = '';
    /** Where each pin was last put. */
    const put = new Map<HTMLElement, string>();
    let rest: Camera | null = null;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // (On a fast screen every second frame will do: it keeps the computer cool.)
      if (!w || !h || now - last < 13 || !map.ready()) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      clock += dt;
      const st = live.current;
      const place = st.picked ? data.places[st.picked] : undefined;
      const way = st.picked ? ways[st.picked] : undefined;

      // ---- Where to look from: all of it, or from the site towards the place picked.
      const asked = `${st.picked} ${w} ${h}`;
      if (asked !== framed) {
        rest = place ? frame(place.at, w, h, TILT) : { ...frame([2600, -12600], w, h, TILT + 0.06), turn: 0.16 };
        framed = asked;
      }
      const want: Camera = { ...rest!, turn: rest!.turn + st.spin };
      if (!st.cam) {
        // At first the model is seen from high up, and tilts into place.
        st.from = calm ? want : { ...want, k: want.k * 0.5, tilt: 0.25, turn: want.turn - 0.7 };
        st.cam = { ...st.from };
      }
      const c = st.cam;
      const round = ((want.turn - c.turn + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (st.from) {
        const f = st.from;
        st.gone = calm ? 1 : Math.min(1, st.gone + dt / MOVE_S);
        const t = ease3(st.gone);
        const turn = ((want.turn - f.turn + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        c.x = f.x + (want.x - f.x) * t;
        c.y = f.y + (want.y - f.y) * t;
        c.k = f.k * Math.pow(want.k / f.k, t);
        c.tilt = f.tilt + (want.tilt - f.tilt) * t;
        c.turn = f.turn + turn * t;
        if (st.gone === 1) st.from = null;
      } else {
        // Arrived: from here it only follows the hand.
        const turn = Math.abs(round) < 0.0006 ? want.turn : c.turn + round * (1 - Math.exp(-14 * dt));
        Object.assign(c, want, { turn });
      }
      const v = look(c, w, h);

      // ---- The ground, its roads and the traffic on them.
      map.begin(c);
      map.roads(6, 1.5, COAST);
      const wide = Math.min(2.2, Math.max(0.9, Math.pow(c.k / 0.04, 0.35)));
      for (let i = 4; i >= 0; i--) {
        const road = ROADS[i];
        const on = Math.min(1, Math.max(0, (c.k - road.from) / (road.from * 0.6 + 0.004)));
        if (on > 0) map.roads(i, road.w * wide, [road.ink[0], road.ink[1], road.ink[2], road.ink[3] * on]);
      }
      map.roads(5, 1.6, METRO);
      if (!calm)
        lamps.forEach(({ cars, xy }, back) => {
          cars.forEach((car, i) => {
            car.m = (car.m + car.v * dt * 4 + car.way.length) % car.way.length;
            const [x, y] = along(car.way, car.m);
            xy.set([x, y, x, y, 0], i * 5);
          });
          map.dots(xy, cars.length, 3, back ? [1, 0.52, 0.41, place ? 0.35 : 0.8] : [1, 0.93, 0.78, place ? 0.4 : 0.95]);
        });
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      // ---- The names on the water, out of the way of a drive and of the pins.
      named = Math.min(1, Math.max(0, named + (place ? -dt : dt) * 3));
      if (named > 0) {
        g.font = `500 13px ${face}`;
        g.letterSpacing = '0.04em';
        g.textAlign = 'center';
        g.fillStyle = `rgba(172,208,232,${(0.8 * named).toFixed(3)})`;
        for (const n of data.names) {
          const p = v.at(n.at[0], n.at[1]);
          if (!p) continue;
          const half = g.measureText(n.text).width / 2;
          if (p[0] < half + 8 || p[0] > w - half - 8 || p[1] < 70 || p[1] > h - 40) continue;
          const under = stops.some((s) => {
            const at = data.places[s.name]?.at;
            const q = at && v.at(at[0], at[1]);
            return !!q && Math.abs(q[0] - p[0]) < half + 18 && q[1] > p[1] - 10 && q[1] - stems[s.name] - 32 < p[1];
          });
          if (!under) g.fillText(n.text, p[0], p[1]);
        }
      }

      // ---- The way there, and the car on it.
      if (way && place) {
        st.since += dt;
        const set = 0.9;
        const lap = DRIVE_S + REST_S;
        const run = Math.max(0, st.since - set);
        const first = run < lap;
        const t = calm ? 1 : ease(Math.min(1, (run % lap) / DRIVE_S));
        const drawn = first ? t : 1;
        map.way(way, way.length * drawn, 12, [GOLD[0], GOLD[1], GOLD[2], 0.3]);
        map.way(way, way.length * drawn, 3.6, GOLD);
        const m = way.length * t;
        const [x, y] = along(way, m);
        const p = v.at(x, y);
        if (p && !calm) {
          const [bx, by2] = along(way, Math.max(0, m - 60));
          const [fx, fy] = along(way, m + 60);
          const [b, f] = [v.at(bx, by2), v.at(fx, fy)];
          const a = b && f ? Math.atan2(f[1] - b[1], f[0] - b[0]) : 0;
          car(g, p[0], p[1], a);
        }
        const told2 = Math.round((first ? t : 1) * 200) / 200;
        if (told2 !== told) st.onDrive((told = told2));
      } else told = -1;

      // ---- The site.
      const home = v.at(0, 0);
      if (home) towers(g, home[0], home[1], calm ? 0.4 : (clock % 2.6) / 2.6);

      // ---- The places, on their stems.
      for (const s of stops) {
        const node = pins.current.get(s.name);
        const at = data.places[s.name]?.at;
        if (!node || !at) continue;
        const p = v.at(at[0], at[1]);
        const mine = s.name === st.picked;
        // (Not over the panel's name or its closing button.)
        const top = p && !mine && (p[0] < 190 || p[0] > w - 76) ? 128 : 60;
        const out = !p || p[0] < 14 || p[0] > w - 14 || p[1] < top || p[1] > h + 10;
        const spot = !p || out ? '' : `${p[0].toFixed(1)}px,${p[1].toFixed(1)}px${mine ? ' picked' : ''}`;
        if (put.get(node) === spot) continue;
        put.set(node, spot);
        node.style.visibility = out ? 'hidden' : 'visible';
        if (!p || out) continue;
        const stem = mine ? 34 : stems[s.name] * Math.min(1, 0.6 + p[2] * 0.4);
        node.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
        node.style.setProperty('--stem', `${stem.toFixed(1)}px`);
        node.style.zIndex = String(mine ? 999 : Math.round(p[1]));
      }
      if (!seen) setSeen(true);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      map.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ways, stops, stems, traffic, calm]);

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    live.current.held = { x: e.clientX, spin: live.current.spin, moved: false };
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const held = live.current.held;
    if (!held) return;
    if (Math.abs(e.clientX - held.x) > 3) held.moved = true;
    live.current.spin = held.spin - (e.clientX - held.x) / 160;
  };
  const up = () => {
    if (live.current.held && !live.current.held.moved) onPick(null);
    live.current.held = null;
  };

  return (
    <div
      ref={box}
      className="relative h-full w-full cursor-grab touch-pan-y overflow-hidden select-none active:cursor-grabbing"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (live.current.held = null)}
    >
      <canvas ref={canvas} className={`absolute inset-0 size-full transition-opacity duration-700 ${seen ? '' : 'opacity-0'}`} role="img" aria-label="Imaginary map of the roads round the site" />
      <canvas ref={over} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
      {stops.map((s) => {
        const mine = s.name === picked;
        return data.places[s.name] ? (
          <button
            key={s.name}
            ref={(n) => void (n ? pins.current.set(s.name, n) : pins.current.delete(s.name))}
            type="button"
            tabIndex={-1}
            aria-label={`${s.name}, ${s.minutes} minutes`}
            onClick={() => onPick(mine ? null : s.name)}
            className="group/pin invisible absolute top-0 left-0 size-0 will-change-transform"
          >
            <span className={`absolute bottom-0 left-0 w-px -translate-x-1/2 bg-linear-to-t from-white/10 to-white/70 ${picked && !mine ? 'opacity-30' : ''}`} style={{ height: 'var(--stem)' }} />
            <span
              className={`absolute grid -translate-x-1/2 place-items-center rounded-full border transition-[background-color,color,opacity,width,height] duration-200 ${
                mine ? 'size-10 border-(--s-accent) bg-(--s-accent) text-[#10141d]' : `size-7 border-white/35 bg-[#1b2438] text-(--s-ink) group-hover/pin:border-(--s-accent) group-hover/pin:text-(--s-accent) ${picked ? 'opacity-45' : ''}`
              }`}
              style={{ bottom: 'var(--stem)' }}
            >
              <PlaceSign kind={s.kind} className={mine ? 'size-5' : 'size-4'} />
            </span>
            <span
              className={`pointer-events-none absolute left-0 -translate-x-1/2 rounded-[7px] bg-[#10141d]/90 px-2 py-1 text-[12px] leading-4 font-medium whitespace-nowrap text-(--s-ink) transition-opacity duration-150 ${mine ? 'opacity-0' : 'opacity-0 group-hover/pin:opacity-100'}`}
              style={{ bottom: 'calc(var(--stem) + 34px)' }}
            >
              {s.name}
            </span>
          </button>
        ) : null;
      })}
    </div>
  );
}

/** A small car from above, its lamps ahead of it: drawn once, then only turned and moved. */
let sprite: HTMLCanvasElement | null = null;
function car(over: CanvasRenderingContext2D, x: number, y: number, a: number) {
  if (!sprite) {
    sprite = document.createElement('canvas');
    [sprite.width, sprite.height] = [58 * 2, 30 * 2];
    const g = sprite.getContext('2d')!;
    g.scale(2, 2);
    g.translate(18, 15);
    const beam = g.createLinearGradient(6, 0, 34, 0);
    beam.addColorStop(0, 'rgba(255,244,214,.55)');
    beam.addColorStop(1, 'rgba(255,244,214,0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(6, -3);
    g.lineTo(34, -11);
    g.lineTo(34, 11);
    g.lineTo(6, 3);
    g.fill();
    g.shadowColor = 'rgba(0,0,0,.6)';
    g.shadowBlur = 6;
    g.fillStyle = '#fbf7ee';
    g.beginPath();
    g.roundRect(-9, -5, 18, 10, 4);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#28324a';
    g.beginPath();
    g.roundRect(0.5, -3.8, 4, 7.6, 1.4);
    g.roundRect(-7, -3.6, 2.6, 7.2, 1.2);
    g.fill();
  }
  over.save();
  over.translate(x, y);
  over.rotate(a);
  over.drawImage(sprite, -18, -15, 58, 30);
  over.restore();
}

/** Our two towers, standing on the map, with a ring going out from their foot. */
function towers(g: CanvasRenderingContext2D, x: number, y: number, t: number) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = `rgba(240,207,150,${(0.7 * (1 - t)).toFixed(3)})`;
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(0, 0, 12 + 34 * t, (12 + 34 * t) * 0.55, 0, 0, 7);
  g.stroke();
  g.fillStyle = 'rgba(240,207,150,.16)';
  g.beginPath();
  g.ellipse(0, 0, 25, 14, 0, 0, 7);
  g.fill();
  const block = (x0: number, w: number, d: number, high: number, rows: number) => {
    g.fillStyle = '#8f6f45';
    g.fillRect(x0 - d, -high + 3, d, high);
    g.fillStyle = '#e3b873';
    g.fillRect(x0, -high, w, high + 3);
    g.fillStyle = '#e3b873';
    g.fillRect(x0 + w * 0.42, -high - 5, w * 0.58, 6);
    g.fillStyle = 'rgba(42,30,14,.72)';
    for (let i = 0; i < rows; i++) for (let k = 0; k < 2; k++) g.fillRect(x0 + 2 + k * (w / 2 - 0.6), -high + 4 + (i * (high - 4)) / rows, w / 2 - 3, (high / rows) * 0.42);
  };
  block(4, 11, 4, 36, 7);
  block(-12, 13, 5, 52, 10);
  g.restore();
}
