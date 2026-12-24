import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { bounds, roomSize, type Pt, type UnitLayout } from '@re/shared';
import { useVisit } from '../../store/visit';
import { LegalLine } from '../../components/Legal';
import { useHome, useMedia } from './hooks';
import { outsideView, roomShots, roomSlugs, spacesOf } from './walk';

// three.js and the room renders only load once someone steps inside.
const Panorama = lazy(() => import('./Panorama'));

const EASE = [0.22, 1, 0.36, 1] as const;

/** The home from above: where you stand and which way you look. */
function WalkMap({ layout, room, at, heading, onPick }: { layout: UnitLayout; room: number; at: Pt; heading: number; onPick: (i: number) => void }) {
  const all = [...layout.rooms, ...layout.outdoor];
  const b = bounds(all.flatMap((r) => r.outline));
  const pad = 1.5;
  const path = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  const [x, y] = at;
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
            className={i !== room && indoor ? 'cursor-pointer transition-[fill] duration-200 hover:fill-white/20' : ''}
            onClick={() => i !== room && indoor && onPick(i)}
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
      {spacesOf(layout).map((r, i) => (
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
  const navigate = useNavigate();
  const narrow = useMedia('(max-width: 767px)');
  // A phone held sideways is wide enough for the plan card, but far too short for it.
  const short = useMedia('(max-height: 500px)');
  const phone = narrow || short;
  const { unit, tower, layout, query, type, slot } = useHome();
  const slugs = useMemo(() => (layout ? roomSlugs(layout) : []), [layout]);
  // Each room's render, made once per home type and turned to match how this home is placed.
  const shots = useMemo(
    () => (type?.layout ? roomShots(type.layout, type.id.replace(/^ut-/, ''), !!slot?.place?.mirrorX, !!slot?.place?.mirrorY) : []),
    [type, slot],
  );
  const index = slugs.indexOf(slug ?? '');
  const [via, setVia] = useState<number | null>(null);
  // Picked on the plan: go straight there instead of walking.
  const [direct, setDirect] = useState(false);
  const [heading, setHeading] = useState(0);
  // Where you are on the plan while walking between rooms.
  const [spot, setSpot] = useState<Pt | null>(null);
  const [copied, setCopied] = useState(false);

  const to = useCallback(
    (i: number, yaw: number | null, straight = false) => {
      if (!unit) return;
      setVia(yaw);
      setDirect(straight);
      navigate(`/unit/${unit.id}/walk/${slugs[i]}?${query}`, { replace: true });
    },
    [unit, slugs, query, navigate],
  );
  const onGo = useCallback((i: number, yaw: number) => to(i, yaw), [to]);
  const jump = (i: number) => to(i, null);
  const teleport = (i: number) => to(i, null, true);

  if (!unit || !tower || !layout) return <Navigate to="/" replace />;
  if (index < 0) return <Navigate to={`/unit/${unit.id}?${query}`} replace />;

  const room = spacesOf(layout)[index];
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
      <Panorama
        layout={layout}
        drawn={type!.layout!}
        mirror={[!!slot?.place?.mirrorX, !!slot?.place?.mirrorY]}
        shots={shots}
        outside={outsideView(unit.floorNumber)}
        room={index}
        via={via}
        direct={direct}
        onGo={onGo}
        onHeading={setHeading}
        onSpot={setSpot}
        compact={narrow}
      />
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
          <button
            type="button"
            onClick={() => useVisit.getState().show(unit.id)}
            className="pointer-events-auto h-10 shrink-0 rounded-full bg-brass-400 px-3.5 text-[12px] font-bold text-ink-950"
          >
            Book a visit
          </button>
          <div className="glass grid size-10 shrink-0 place-items-center rounded-full">
            <Compass heading={heading} />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
          <div className="glass-strong rounded-2xl py-1">
            <RoomTabs layout={layout} room={index} onPick={jump} />
          </div>
          <p className="px-2 text-center text-[9.5px] leading-snug text-white/60">Computer-generated view. Furniture and décor are for illustration only.</p>
          <LegalLine className="px-2 text-center text-white/60" />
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
          <span>←</span> Home {unit.id}
          <span className="hidden lg:inline">in 3D</span>
        </button>
        <div className="min-w-0 flex-1 pt-0.5">{title}</div>
        <div className="pointer-events-auto flex shrink-0 items-center gap-3">
          <button
            onClick={share}
            aria-label={copied ? 'Link copied' : 'Share this room'}
            className="glass flex h-10 items-center gap-2 rounded-xl px-3.5 text-[12.5px] font-medium text-white/90"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" className="text-white/70">
              <path d="M7 1.5v7M4.2 4.2 7 1.5l2.8 2.7M2.5 7.5v4h9v-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="hidden lg:inline">{copied ? 'Link copied' : 'Share'}</span>
          </button>
          <button
            type="button"
            onClick={() => useVisit.getState().show(unit.id)}
            className="flex h-10 items-center rounded-xl bg-brass-400 px-4 text-[12px] font-bold tracking-[0.06em] whitespace-nowrap text-ink-950 transition-colors hover:bg-brass-300"
          >
            Book a visit
          </button>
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
        <WalkMap layout={layout} room={index} at={spot ?? shots[index]?.at ?? [0, 0]} heading={heading} onPick={teleport} />
        <p className="mt-2 flex justify-between text-[10px] text-white/55">
          <span>You are here</span>
          <span>Tap a room to jump</span>
        </p>
        <p className="mt-2.5 border-t border-white/10 pt-2 text-[9.5px] leading-snug text-white/50">Computer-generated view. Furniture and décor are for illustration only.</p>
        <LegalLine className="mt-1" />
      </motion.div>

      <motion.div
        className="absolute inset-x-5 bottom-5 flex items-end gap-5"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.4, ease: EASE }}
      >
        <div className="flex min-w-0 flex-1 justify-center">
          <div className="glass-strong max-w-full rounded-2xl py-1">
            <RoomTabs layout={layout} room={index} onPick={jump} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 pb-1 text-right">
          <span className="leading-tight">
            <span className="block text-[11.5px] font-semibold text-white">Drag to look around</span>
            <span className="block text-[10px] text-white/55">Tap a doorway to walk through</span>
          </span>
          <span className="glass grid size-10 place-items-center rounded-full">
            <Compass heading={heading} />
          </span>
        </div>
      </motion.div>
    </div>
  );
}
