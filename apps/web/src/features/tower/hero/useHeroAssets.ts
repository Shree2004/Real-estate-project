import { useEffect, useState } from 'react';

export interface LayerRect {
  file: string;
  /** The same layer at about noon (the render as shot is the sunset). */
  dayFile?: string;
  /** Placement in frame units (1 = frame width; the frame is square). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TowerLayers {
  building: LayerRect;
  /** Night: the tower's lit windows on black, blended with "screen". */
  windows: LayerRect;
  /** Where the tower stands in the render, in frame units right of the spot it is drawn at. */
  offset: number;
}

export interface HeroManifest {
  frame: number;
  margin: number;
  sky: LayerRect;
  /** One cut-out per tower id, each drawn centred on the same spot. */
  towers: Record<string, TowerLayers>;
  /** Trees, clubhouse and road, as in the render. lights: the clubhouse and lamps at night, on black. */
  fg: { layer: LayerRect; lights: LayerRect };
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
      const layers = [
        m.sky,
        m.fg.layer,
        m.fg.lights,
        ...Object.values(m.towers).flatMap((t) => [t.building, t.windows]),
      ];
      await Promise.all(
        layers
          .flatMap((l) => [l.file, l.dayFile])
          .filter((f): f is string => Boolean(f))
          .map((f) => {
            const img = new Image();
            img.src = `${base}/${f}`;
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
