import { useEffect, useRef, useState, type RefObject } from 'react';
import type { TimeOfDay } from '@re/shared';
import { TIMES, type Estate } from './scene';
import { createTowerGL, type TowerGL } from './towerGL';

export interface LayerRect {
  /** Placement in frame units (1 = frame width; the frame is square). */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The scenery round the towers (apps/web/scripts/bake_hero.py). Files are <layer>-<time>.webp. */
export interface HeroManifest {
  sky: LayerRect;
  /** Trees, clubhouse and road. */
  fg: LayerRect;
  /** The strip of both that a phone held upright can show: files <layer>-<time>-p.webp. */
  phone: { sky: LayerRect; fg: LayerRect };
}

/** One time of day's scenery, as it is loaded: the whole width, or a phone's strip of it. */
export interface Scenery {
  time: TimeOfDay;
  strip: boolean;
}
export const sceneryFile = (layer: 'sky' | 'fg', s: Scenery) => `${layer}-${s.time}${s.strip ? '-p' : ''}.webp`;

export interface HeroData {
  manifest: HeroManifest;
  estate: Estate;
}

const json = async <T,>(url: string): Promise<T> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
};

const decode = async (url: string) => {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
};

/** A picture for the graphics card, colours kept as they are under its transparent parts. */
const bitmap = async (url: string): Promise<ImageBitmap | HTMLImageElement> => {
  if (!('createImageBitmap' in window)) return decode(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
};

const idle = () => new Promise<void>((done) => ('requestIdleCallback' in window ? requestIdleCallback(() => done(), { timeout: 1500 }) : setTimeout(done, 200)));

/**
 * Loads the scene for the time of day asked for and hands the towers to the graphics card. The
 * page appears with half-size towers. On a large screen the full-size ones and the other times
 * follow while nothing is moving; a phone loads another time only when it is asked for.
 * `strip` says whether a phone's strip of the scenery covers the page.
 */
export function useHeroAssets(base: string, time: TimeOfDay, canvas: RefObject<HTMLCanvasElement | null>, moving: RefObject<() => boolean>, strip: (d: HeroData) => boolean) {
  const [data, setData] = useState<HeroData | null>(null);
  /** The scenery on show: the time asked for, once it has loaded. */
  const [scenery, setScenery] = useState<Scenery | null>(null);
  /** The scenery loaded or on its way: the page holds these pictures, to fade between them. */
  const [held, setHeld] = useState<Scenery[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** No WebGL here: the page shows the renders as flat pictures. */
  const [flat, setFlat] = useState(false);
  const gl = useRef<TowerGL | null>(null);
  const jobs = useRef(new Map<string, Promise<void>>());
  const [live, setLive] = useState(0);
  const cut = !!data && strip(data);

  useEffect(() => {
    let alive = true;
    Promise.all([json<HeroManifest>(`${base}/manifest.json`), json<Estate>(`${base}/towers.json`)])
      .then(([manifest, estate]) => alive && setData({ manifest, estate }))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [base]);

  useEffect(() => {
    const node = canvas.current;
    if (!data || !node) return;
    const cache = jobs.current;
    const start = () => {
      cache.clear();
      try {
        gl.current = createTowerGL(node, data.estate);
      } catch (e) {
        console.error(e);
        gl.current = null;
      }
      setFlat(!gl.current);
      setLive((n) => n + 1);
    };
    const lost = (e: Event) => {
      e.preventDefault();
      gl.current = null;
    };
    start();
    node.addEventListener('webglcontextlost', lost);
    node.addEventListener('webglcontextrestored', start);
    return () => {
      node.removeEventListener('webglcontextlost', lost);
      node.removeEventListener('webglcontextrestored', start);
      gl.current?.dispose();
      gl.current = null;
      cache.clear();
    };
  }, [data, canvas]);

  useEffect(() => {
    if (!data || !live) return;
    let alive = true;
    const towers = Object.entries(data.estate.towers);
    const once = (key: string, run: () => Promise<unknown>) => {
      const cache = jobs.current;
      let job = cache.get(key);
      if (!job) {
        job = run().then(() => undefined);
        job.catch(() => cache.delete(key));
        cache.set(key, job);
      }
      return job;
    };
    const still = async () => {
      while (alive && moving.current?.()) await new Promise((r) => setTimeout(r, 200));
      await idle();
    };
    const put = async (name: string, t: TimeOfDay, file: string, wait: boolean) => {
      const image = await bitmap(`${base}/${file}`);
      if (wait) await still();
      gl.current?.upload(name, t, image);
      if ('close' in image) image.close();
    };
    const scene = async (t: TimeOfDay, wait: boolean) => {
      const s = { time: t, strip: cut };
      setHeld((all) => (all.some((h) => h.time === t && h.strip === cut) ? all : [...all, s]));
      await Promise.all([
        once(sceneryFile('sky', s), () => Promise.all([decode(`${base}/${sceneryFile('sky', s)}`), decode(`${base}/${sceneryFile('fg', s)}`)])),
        once(t, () =>
          Promise.all(
            towers.flatMap(([id, tower]): Promise<unknown>[] =>
            gl.current
              ? [put(id, t, `${id}-${t}-s.webp`, wait), ...Object.keys(tower.cards).map((c) => put(`${id}-${c}`, t, `${id}-${c}-${t}.webp`, wait))]
              : [decode(`${base}/${id}-${t}-s.webp`)],
            ),
          ),
        ),
      ]);
    };
    // A phone, also one on its side. Half-size towers are enough there, and all that some devices take.
    const phone = window.innerWidth < 768 || Math.min(window.screen.width, window.screen.height) < 600;
    const full = !phone && (gl.current?.maxSize ?? 0) >= 5000;
    const sharp = async (t: TimeOfDay) => {
      if (!full) return;
      for (const [id] of towers) {
        if (!alive) return;
        await once(`${id}-${t}-full`, () => put(id, t, `${id}-${t}.webp`, true));
      }
    };
    scene(time, false)
      .then(async () => {
        if (!alive) return;
        setScenery({ time, strip: cut });
        await sharp(time);
        if (phone) return;
        for (const t of TIMES) if (alive && t !== time) await scene(t, true);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [data, live, time, base, moving, cut]);

  return { data, scenery, held, error, flat, gl };
}
