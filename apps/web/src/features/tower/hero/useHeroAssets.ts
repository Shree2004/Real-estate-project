import { useEffect, useState } from 'react';

export interface LayerRect {
  file: string;
  /** Placement in frame units (1 = frame width; the frame is square). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeroManifest {
  frame: number;
  margin: number;
  sky: LayerRect;
  building: LayerRect;
  windows: LayerRect;
  fg: LayerRect;
  /** Street lamp heads, in photo fractions. */
  lamps: [number, number][];
}

/** Loads the baked layer manifest and decodes every layer before the hero appears. */
export function useHeroAssets(base: string) {
  const [manifest, setManifest] = useState<HeroManifest | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const m: HeroManifest = await fetch(`${base}/manifest.json`).then((r) => {
        if (!r.ok) throw new Error(`manifest ${r.status}`);
        return r.json();
      });
      await Promise.all(
        [m.sky, m.building, m.windows, m.fg].map((l) => {
          const img = new Image();
          img.src = `${base}/${l.file}`;
          return img.decode();
        }),
      );
      if (alive) setManifest(m);
    })().catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [base]);

  return { manifest, error };
}
