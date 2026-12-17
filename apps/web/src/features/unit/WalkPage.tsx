import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { bounds, roomSize, type Pt, type UnitLayout } from '@re/shared';
import { useHome, useMedia } from './hooks';
import { clockOf, LIGHTS, roomSlugs, standAt } from './walk';

// three.js and the photos only load once someone steps inside.
const Panorama = lazy(() => import('./Panorama'));

const EASE = [0.22, 1, 0.36, 1] as const;
const lightIndex = (name: string | null) => {
  const i = LIGHTS.findIndex((l) => l.toLowerCase() === name);
  return i < 0 ? 1 : i;
};

/** The sun, or the moon after dark. */
function SunMoon({ t }: { t: number }) {
  if (t > 2.5)
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <path d="M10.8 11.6A5 5 0 0 1 6.4 3.1a5.2 5.2 0 1 0 6.5 6.5 5 5 0 0 1-2.1 2Z" fill="#dfe7ff" />
      </svg>
    );
  const c = t > 1.6 ? '#ffb46b' : '#ffe2a3';
  return (
    <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden>
      <circle r="3.6" fill={c} />
      {Array.from({ length: 8 }, (_, i) => (
        <line key={i} x1="0" y1="-5.6" x2="0" y2="-7.4" stroke={c} strokeWidth="1.4" strokeLinecap="round" transform={`rotate(${i * 45})`} />
      ))}
    </svg>
  );
}

/** "Explore the light": morning to night on the same room. */
function LightSlider({ value, onChange, onDone, compact }: { value: number; onChange: (v: number) => void; onDone: (v: number) => void; compact?: boolean }) {
  const pct = (value / 3) * 100;
  return (
    <div className={compact ? '' : 'w-[300px]'}>
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-semibold text-white">Explore the light</span>
        <span className="text-[12px] text-white/70 tabular-nums">{clockOf(value)}</span>
      </div>
      <div className="relative mt-3 h-9">
        <div
          className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full"
          style={{ background: 'linear-gradient(90deg, #f6d9a4, #ffffff 33%, #ff9d5c 66%, #2b3d78)' }}
        />
        <div
          className="pointer-events-none absolute top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-black/40 shadow-lg backdrop-blur-md"
          style={{ left: `${pct}%` }}
        >
          <SunMoon t={value} />
        </div>
        <input
          type="range"
          min={0}
          max={3}
          step={0.01}
          value={value}
          aria-label="Time of day"
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerUp={(e) => onDone(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => onDone(Number((e.target as HTMLInputElement).value))}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        />
      </div>
      <div className="mt-1 flex justify-between text-[10.5px] text-white/60">
        {LIGHTS.map((l, i) => (
          <button key={l} onClick={() => (onChange(i), onDone(i))} className={`transition-colors hover:text-white ${Math.round(value) === i ? 'text-white' : ''}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The home from above: where you stand and which way you look. */
function WalkMap({ layout, room, heading, onPick }: { layout: UnitLayout; room: number; heading: number; onPick: (i: number) => void }) {
  const all = [...layout.rooms, ...layout.outdoor];
  const b = bounds(all.flatMap((r) => r.outline));
  const pad = 1.5;
  const path = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  const [x, y] = standAt(layout.rooms[room]);
  const deg = (heading * 180) / Math.PI;
  return (
    <svg viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`} className="block w-full">
      {all.map((r, i) => {
        const indoor = i < layout.rooms.length;
        return (
          <path
            key={i}
            d={path(r.outline)}
            fill={i === room ? 'rgba(240,207,150,.4)' : indoor ? 'rgba(255,255,255,.07)' : 'rgba(126,165,99,.22)'}
            stroke="rgba(255,255,255,.42)"
            strokeWidth={0.3}
            className={indoor && i !== room ? 'cursor-pointer transition-[fill] duration-200 hover:fill-white/20' : ''}
            onClick={() => indoor && i !== room && onPick(i)}
          >
            <title>{r.name}</title>
          </path>
        );
      })}
      <g transform={`translate(${x} ${y}) rotate(${deg})`}>
        <path d="M0 0 L-5.2 -9 A10.4 10.4 0 0 1 5.2 -9 Z" fill="url(#cone)" />
        <circle r="1.5" fill="#f0cf96" stroke="#0b1222" strokeWidth="0.5" />
      </g>
      <defs>
        <radialGradient id="cone" cx="0" cy="0" r="10.4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f0cf96" stopOpacity="0.75" />
          <stop offset="1" stopColor="#f0cf96" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function RoomTabs({ layout, room, onPick }: { layout: UnitLayout; room: number; onPick: (i: number) => void }) {
  const active = useRef<HTMLButtonElement>(null);
  // Keep the current room's tab in view (scrolling only the tab row).
  useEffect(() => {
    const b = active.current;
    const row = b?.parentElement;
    if (b && row) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  }, [room]);
  return (
    <div className="flex max-w-full gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
      {layout.rooms.map((r, i) => (
        <button
          key={i}
          ref={i === room ? active : undefined}
          onClick={() => i !== room && onPick(i)}
          className={`relative shrink-0 px-3 py-2 text-[12.5px] whitespace-nowrap transition-colors ${i === room ? 'font-semibold text-white' : 'text-white/60 hover:text-white'}`}
        >
          {r.name}
          {i === room && <motion.span layoutId="walk-tab" className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brass-300" />}
        </button>
      ))}
    </div>
  );
}

const Compass = ({ heading }: { heading: number }) => (
  <svg width="26" height="26" viewBox="-13 -13 26 26" style={{ transform: `rotate(${(-heading * 180) / Math.PI}deg)` }} aria-hidden>
    <circle r="12" fill="none" stroke="rgba(255,255,255,.35)" />
    <path d="M0 -9 L3 1 L0 -0.5 L-3 1 Z" fill="#f0cf96" />
  </svg>
);

/** S4 — standing inside the home, room by room. */
export function WalkPage() {
  const { room: slug } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const phone = useMedia('(max-width: 767px)');
  const { unit, tower, layout, query, edges } = useHome();
  const slugs = useMemo(() => (layout ? roomSlugs(layout) : []), [layout]);
  const index = slugs.indexOf(slug ?? '');
  const [via, setVia] = useState<number | null>(null);
  const [heading, setHeading] = useState(0);
  const [light, setLight] = useState(() => lightIndex(params.get('light')));
  const [settledLight, setSettledLight] = useState(() => lightIndex(params.get('light')));
  const [copied, setCopied] = useState(false);

  const lightQ = Math.round(settledLight) === 1 ? '' : `&light=${LIGHTS[Math.round(settledLight)].toLowerCase()}`;
  const to = useCallback(
    (i: number, yaw: number | null) => {
      if (!unit) return;
      setVia(yaw);
      navigate(`/unit/${unit.id}/walk/${slugs[i]}?${query}${lightQ}`, { replace: true });
    },
    [unit, slugs, query, lightQ, navigate],
  );
  const onGo = useCallback((i: number, yaw: number) => to(i, yaw), [to]);
  const jump = (i: number) => to(i, null);
  const settle = (v: number) => {
    setSettledLight(v);
    const name = LIGHTS[Math.round(v)].toLowerCase();
    if (unit) navigate(`/unit/${unit.id}/walk/${slug}?${query}${Math.round(v) === 1 ? '' : `&light=${name}`}`, { replace: true });
  };

  if (!unit || !tower || !layout) return <Navigate to="/" replace />;
  if (index < 0) return <Navigate to={`/unit/${unit.id}?${query}`} replace />;

  const room = layout.rooms[index];
  const exit = () => navigate(`/unit/${unit.id}?${query}`);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  const stage = (
    <Suspense
      fallback={
        <div className="absolute inset-0 grid place-items-center text-[12px] text-white/60">
          <span className="flex items-center gap-3">
            <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
            Stepping inside…
          </span>
        </div>
      }
    >
      <Panorama layout={layout} edges={edges} room={index} via={via} light={light} onGo={onGo} onHeading={setHeading} compact={phone} />
    </Suspense>
  );

  const shade = <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(5,9,18,.55), transparent 22%, transparent 68%, rgba(5,9,18,.7))' }} />;

  const title = (
    <div className="min-w-0 leading-tight">
      <motion.p key={index} className="truncate font-display text-[22px] text-white md:text-[26px]" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }}>
        {room.name}
      </motion.p>
      <p className="truncate text-[11px] text-white/65 tabular-nums">
        Home {unit.id} · {tower.name} · Floor {unit.floorNumber} · {roomSize(room)}
      </p>
    </div>
  );

  if (phone) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-ink-950">
        <div className="absolute inset-0">{stage}</div>
        {shade}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 p-3" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <button onClick={exit} aria-label={`Back to home ${unit.id} in 3D`} className="glass pointer-events-auto grid size-10 shrink-0 place-items-center rounded-full text-white">
            ←
          </button>
          <div className="min-w-0 flex-1 pt-0.5">{title}</div>
          <div className="glass grid size-10 shrink-0 place-items-center rounded-full">
            <Compass heading={heading} />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
          <div className="glass-strong rounded-2xl px-4 py-3">
            <LightSlider value={light} onChange={setLight} onDone={settle} compact />
          </div>
          <div className="glass-strong rounded-2xl py-1">
            <RoomTabs layout={layout} room={index} onPick={jump} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <div className="absolute inset-0">{stage}</div>
      {shade}

      <motion.div
        className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-4 p-5"
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.3, ease: EASE }}
      >
        <button
          onClick={exit}
          className="glass pointer-events-auto flex h-11 shrink-0 items-center gap-2 rounded-full pr-4 pl-3 text-[12.5px] font-medium text-white transition-colors hover:text-brass-300"
        >
          <span>←</span> Home {unit.id} in 3D
        </button>
        <div className="pt-0.5">{title}</div>
        <div className="pointer-events-auto ml-auto flex items-center gap-3">
          <button onClick={share} className="glass flex h-10 items-center gap-2 rounded-xl px-3.5 text-[12.5px] font-medium text-white/90">
            <svg width="14" height="14" viewBox="0 0 14 14" className="text-white/70">
              <path d="M7 1.5v7M4.2 4.2 7 1.5l2.8 2.7M2.5 7.5v4h9v-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {copied ? 'Link copied' : 'Share'}
          </button>
          <a href="#" className="flex h-10 items-center rounded-xl bg-brass-400 px-4 text-[12px] font-bold tracking-[0.06em] text-ink-950 transition-colors hover:bg-brass-300">
            Book a visit
          </a>
          <button onClick={exit} aria-label="Leave the walk-through" className="glass grid size-10 place-items-center rounded-xl text-white/80 hover:text-white">
            ✕
          </button>
        </div>
      </motion.div>

      <motion.div
        className="glass absolute top-[84px] right-5 w-[210px] rounded-2xl p-3"
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5, delay: 0.45, ease: EASE }}
      >
        <WalkMap layout={layout} room={index} heading={heading} onPick={jump} />
        <p className="mt-2 flex justify-between text-[10px] text-white/55">
          <span>You are here</span>
          <span>Tap a room to jump</span>
        </p>
      </motion.div>

      <motion.div
        className="absolute inset-x-5 bottom-5 flex items-end gap-5"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.4, ease: EASE }}
      >
        <div className="glass-strong shrink-0 rounded-2xl px-4 py-3">
          <LightSlider value={light} onChange={setLight} onDone={settle} />
        </div>
        <div className="flex min-w-0 flex-1 justify-center">
          <div className="glass-strong max-w-full rounded-2xl py-1">
            <RoomTabs layout={layout} room={index} onPick={jump} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 pb-1 text-right">
          <span className="leading-tight">
            <span className="block text-[11.5px] font-semibold text-white">360° · Drag to look around</span>
            <span className="block text-[10px] text-white/55">Arrows on the floor walk you room to room</span>
          </span>
          <span className="glass grid size-10 place-items-center rounded-full">
            <Compass heading={heading} />
          </span>
        </div>
      </motion.div>
    </div>
  );
}
