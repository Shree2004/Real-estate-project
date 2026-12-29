import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { HeroHandle } from '../hero/HeroStage';
import { HANDLE, HEART, TAG, tagPath } from './tag';

const ROSE = '/assets/opening/rose.webp';
const LEVER = '/assets/opening/lever.webp';

/** How long the door is looked at before it opens, at least (it waits for the pictures too), s. */
const LOOK_S = 2.5;
/** The handle goes down, then the camera goes in through the tag: seconds. */
const PRESS_S = 0.42;
const GO_S = 1.75;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const out = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** The front page opens on a door only when the site itself is opened (or refreshed) there. */
let due = window.location.pathname === '/';
export const openingDue = () => due;

/** Where the door and its tag stand on a page this size. u: px per unit of the tag. */
function hang(vw: number, vh: number) {
  const narrow = vw < 760;
  const u = Math.min((vh * (narrow ? 0.72 : 0.84)) / (TAG.bottom - TAG.top), (vw * (narrow ? 0.56 : 0.3)) / (TAG.right - TAG.left));
  const high = (TAG.bottom - TAG.top) * u;
  return { u, x: vw * (narrow ? 0.36 : 0.435), y: (vh - high) / 2 - TAG.top * u, narrow };
}

/**
 * The page's opening. A white door, a brass handle, and a tag on it with our own building: the tag
 * swings to rest while the pictures load, the handle goes down, and the camera goes in through the
 * tag. What is on the tag is the page itself (`children`, cut to the tag's outline), so it arrives
 * without a seam.
 */
export function Opening({ stage, ready, onGo, onArrive, children }: { stage: RefObject<HeroHandle | null>; /** The pictures are in. */ ready: boolean; /** The camera sets off. */ onGo: () => void; /** The page fills the screen. */ onArrive: () => void; children: ReactNode }) {
  const [on, setOn] = useState(due);
  const win = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLDivElement>(null);
  const shadow = useRef<SVGSVGElement>(null);
  const lever = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const live = useRef({ ready, skip: false, onGo, onArrive });
  Object.assign(live.current, { ready, onGo, onArrive });

  useEffect(() => {
    if (!on) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    let last = performance.now();
    /** Seconds the door has been in view, and since the handle went down. */
    let seen = 0;
    let going = -1;
    let left = false;
    let shown = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      seen += dt;
      const { ready: loaded, skip } = live.current;
      if (loaded) shown = Math.min(1, shown + dt / 0.6);
      if (going < 0 && loaded && shown >= 1 && (seen > LOOK_S || skip)) going = 0;
      if (going >= 0) going += dt;
      const node = win.current;
      if (!node || !door.current) return;

      const vw = node.offsetWidth;
      const vh = node.offsetHeight;
      const at = hang(vw, vh);
      const press = clamp(going / PRESS_S);
      const go = clamp((going - PRESS_S * 0.8) / GO_S);
      const e = inOut(go);
      if (go > 0 && !left) {
        left = true;
        live.current.onGo();
      }

      // ---- The tag: hung a moment ago, swinging to rest.
      const settle = Math.exp(-1.25 * seen) * (1 - go);
      const swing = calm ? 0 : (11 * Math.cos(seen * 4.4) * settle + 0.5 * Math.sin(seen * 1.3) * (1 - settle)) * (1 - e);

      // ---- Going in: the door comes past fast, being near; the building, far off, only grows a little.
      const big = Math.max((vw * 1.12) / (TAG.right - TAG.left), (vh * 1.12) / ((TAG.bottom - HEART[1]) * 2));
      const k = at.u * Math.pow(big / at.u, e);
      const heart = [mix(at.x + HEART[0] * at.u, vw / 2, e), mix(at.y + HEART[1] * at.u, vh / 2, e)];
      const neck = [heart[0] - HEART[0] * k, heart[1] - HEART[1] * k];
      door.current.style.transform = `translate3d(${neck[0].toFixed(2)}px,${neck[1].toFixed(2)}px,0) scale(${k.toFixed(5)})`;
      if (shadow.current) shadow.current.style.transform = `rotate(${swing.toFixed(3)}deg)`;

      // ---- The page on the tag: the building between the tag's shoulder and its foot.
      const f = stage.current?.frame();
      const point = f ?? { x: vw / 2, roof: vh * 0.13, foot: vh, width: vh * 0.32 };
      const s0 = Math.min((470 * at.u) / (point.foot - point.roof), (0.74 * (TAG.right - TAG.left) * at.u) / point.width);
      const s = Math.exp(mix(Math.log(s0), 0, e));
      const foot = [mix(at.x, point.x, e), mix(at.y + TAG.bottom * at.u, point.foot, e)];
      const t = [foot[0] - point.x * s, foot[1] - point.foot * s];
      const local = [(neck[0] - t[0]) / s, (neck[1] - t[1]) / s];
      if (go < 1) {
        node.style.transformOrigin = `${local[0].toFixed(2)}px ${local[1].toFixed(2)}px`;
        // (Turned about the neck, which the scaling moves to its place.)
        node.style.transform = `translate(${(neck[0] - local[0]).toFixed(2)}px,${(neck[1] - local[1]).toFixed(2)}px) rotate(${swing.toFixed(3)}deg) scale(${s.toFixed(5)})`;
        node.style.clipPath = `path('${tagPath(k / s, local[0], local[1])}')`;
      }
      node.style.setProperty('--in', shown.toFixed(3));

      if (lever.current) {
        lever.current.style.transform = `${door.current.style.transform} rotate(${(17 * out(press) * (1 - 0.5 * go)).toFixed(2)}deg)`;
        lever.current.style.opacity = String(1 - clamp((go - 0.45) / 0.25));
      }
      if (words.current) {
        words.current.style.opacity = String(1 - clamp(press * 1.4));
        words.current.style.left = `${at.x + (TAG.right + (at.narrow ? 34 : 62)) * at.u}px`;
        words.current.style.top = `${at.y + 292 * at.u}px`;
        words.current.style.visibility = 'visible';
      }
      if (line.current) line.current.style.transform = `scaleX(${clamp((loaded ? 1 : 0.55) * (seen / LOOK_S)).toFixed(3)})`;

      if (go >= 1) {
        cancelAnimationFrame(raf);
        due = false;
        document.documentElement.classList.remove('door');
        node.style.transform = node.style.clipPath = node.style.transformOrigin = '';
        setOn(false);
        live.current.onArrive();
      }
    };
    raf = requestAnimationFrame(tick);
    const hurry = () => {
      live.current.skip = true;
    };
    window.addEventListener('pointerdown', hurry);
    window.addEventListener('keydown', hurry);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', hurry);
      window.removeEventListener('keydown', hurry);
    };
  }, [on, stage]);

  return (
    <div className="absolute inset-0 overflow-hidden">
      {on && (
        <div className="absolute inset-0 bg-[#f5f3ee]" aria-hidden>
          {/* The door, drawn in the tag's units about the neck. */}
          <div ref={door} className="absolute top-0 left-0 size-0 origin-top-left will-change-transform">
            <Door />
            <img src={ROSE} alt="" draggable={false} className="absolute max-w-none" style={{ left: HANDLE.x, top: HANDLE.y, width: HANDLE.w, height: HANDLE.h }} />
            <svg ref={shadow} className="absolute top-0 left-0 size-px origin-top-left overflow-visible will-change-transform">
              <path d={tagPath(1, 5, 14)} fill="#4a4038" opacity={0.34} style={{ filter: 'blur(15px)' }} />
              <path d={tagPath(1, 1.5, 4)} fill="#3a322b" opacity={0.3} style={{ filter: 'blur(3px)' }} />
            </svg>
          </div>
        </div>
      )}
      {/* The page. While the door is shut, only as much of it as the tag shows. */}
      <div ref={win} className={`absolute inset-0 ${on ? 'pointer-events-none bg-[linear-gradient(#4a7cb8,#a9b9cc_55%,#e8c9a4)] will-change-transform' : ''}`} style={on ? { clipPath: 'inset(50%)' } : undefined}>
        {/* On a phone the picture ends above the words at the foot of the page: its dark goes on to every side. */}
        {on && <div aria-hidden className="absolute -inset-x-full top-[78%] -bottom-full bg-[#0a0e1a] lg:hidden" />}
        {children}
      </div>
      {on && (
        <>
          <div ref={lever} className="pointer-events-none absolute top-0 left-0 z-10 size-0 origin-top-left will-change-transform" aria-hidden>
            <img src={LEVER} alt="" draggable={false} className="absolute max-w-none" style={{ left: HANDLE.x, top: HANDLE.y, width: HANDLE.w, height: HANDLE.h }} />
          </div>
          <div ref={words} role="status" className="pointer-events-none invisible absolute z-10 text-[#23262d]">
            <p className="font-display text-[24px] leading-[1.22] sm:text-[clamp(30px,5.4vh,52px)]">
              {['Come in,', 'take a look', 'around'].map((w, i) => (
                <span key={w} className="block overflow-hidden">
                  <span className="opening-line block" style={{ animationDelay: `${0.35 + i * 0.12}s` }}>
                    {w}
                  </span>
                </span>
              ))}
            </p>
            <span className="mt-5 block h-px w-14 bg-[#23262d]/15 sm:mt-7 sm:w-20">
              <span ref={line} className="block h-full origin-left scale-x-0 bg-[#23262d]" />
            </span>
            <span className="sr-only">Loading</span>
          </div>
        </>
      )}
    </div>
  );
}

/** The panels of the door round the handle: two fine lines each, mitred at the corners. */
function Door() {
  const far = 4000;
  const panel = (x0: number, y0: number, x1: number, y1: number) => {
    const d = 32;
    return `M${x0} ${y0}H${x1}V${y1}H${x0}ZM${x0 + d} ${y0 + d}H${x1 - d}V${y1 - d}H${x0 + d}ZM${x0} ${y0}l${d} ${d}M${x1} ${y0}l${-d} ${d}M${x1} ${y1}l${-d} ${-d}M${x0} ${y1}l${d} ${-d}`;
  };
  return (
    <svg className="absolute top-0 left-0 size-px overflow-visible" fill="none" stroke="#d8d3ca" strokeWidth={1.3}>
      <circle cx={70} cy={225} r={560} fill="#efebe3" stroke="none" />
      <path d={`M-196 ${-far}V${far}`} />
      <path d={`M-204 ${-far}V${far}`} stroke="#e4dfd6" />
      <path d={panel(212, -1500, 1060, -150)} />
      <path d={panel(212, 92, 1060, 1500)} />
      <path d={panel(-1500, -1500, -330, -150)} opacity={0.55} />
      <path d={panel(-1500, 92, -330, 1500)} opacity={0.55} />
    </svg>
  );
}
