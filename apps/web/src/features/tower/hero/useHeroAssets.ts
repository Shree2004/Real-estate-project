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
}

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
 * page appears with half-size towers; the full-size ones, and the other times, follow while
 * nothing is moving.
 */
export function useHeroAssets(base: string, time: TimeOfDay, canvas: RefObject<HTMLCanvasElement | null>, moving: RefObject<() => boolean>) {
  const [data, setData] = useState<HeroData | null>(null);
  /** The time of day on show: the one asked for, once it has loaded. */
  const [shown, setShown] = useState<TimeOfDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** No WebGL here: the page shows the renders as flat pictures. */
  const [flat, setFlat] = useState(false);
  const gl = useRef<TowerGL | null>(null);
  const jobs = useRef(new Map<string, Promise<void>>());
  const [live, setLive] = useState(0);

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
    const scene = (t: TimeOfDay, wait: boolean) =>
      once(`${t}`, () =>
        Promise.all<unknown>([
          decode(`${base}/sky-${t}.webp`),
          decode(`${base}/fg-${t}.webp`),
          ...towers.flatMap(([id, tower]): Promise<unknown>[] =>
            gl.current
              ? [put(id, t, `${id}-${t}-s.webp`, wait), ...Object.keys(tower.cards).map((c) => put(`${id}-${c}`, t, `${id}-${c}-${t}.webp`, wait))]
              : [decode(`${base}/${id}-${t}-s.webp`)],
          ),
        ]),
      );
    // Half-size towers are enough on a phone's screen, and all that some devices take.
    const full = window.innerWidth >= 768 && (gl.current?.maxSize ?? 0) >= 5000;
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
        setShown(time);
        await sharp(time);
        for (const t of TIMES) if (alive && t !== time) await scene(t, true);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [data, live, time, base, moving]);

  return { data, shown, error, flat, gl };
}
