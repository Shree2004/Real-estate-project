import { useLayoutEffect, useRef, useState } from 'react';

/** Dots of one colour, drawn as one line: each is a stroke of no length with round ends. */
export const Dots = ({ at, size, color, opacity }: { at: [x: number, y: number][]; size: number; color: string; opacity?: number }) =>
  at.length ? <path d={at.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join('')} stroke={color} strokeWidth={size} strokeLinecap="round" opacity={opacity} /> : null;

const PITCH = 6;
const ROWS = 7;

/** A few numbers as columns of dots, the largest as high as the picture. What they are is said under it. */
export function MiniDots({ values, color, said }: { values: number[]; color: string; said: string }) {
  const most = Math.max(1, ...values);
  const [on, off]: [number, number][][] = [[], []];
  values.forEach((v, c) => {
    const full = v ? Math.max(1, Math.round((v / most) * ROWS)) : 0;
    for (let r = 0; r < ROWS; r++) (r < full ? on : off).push([(c + 0.5) * PITCH, (ROWS - r - 0.5) * PITCH]);
  });
  return (
    <figure className="shrink-0">
      <svg viewBox={`0 0 ${values.length * PITCH} ${ROWS * PITCH}`} width={values.length * PITCH} height={ROWS * PITCH} fill="none" className="block" aria-hidden>
        <Dots at={off} size={3.4} color={color} opacity={0.16} />
        <Dots at={on} size={4.2} color={color} />
      </svg>
      <figcaption className="mt-1 text-[12px] leading-4 whitespace-nowrap text-(--s-mute)">{said}</figcaption>
    </figure>
  );
}

/** How wide something is drawn, kept up to date. */
export function useWidth<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const look = () => setWidth(box.current?.clientWidth ?? 0);
    look();
    const eye = new ResizeObserver(look);
    eye.observe(box.current!);
    return () => eye.disconnect();
  }, []);
  return [box, width] as const;
}
