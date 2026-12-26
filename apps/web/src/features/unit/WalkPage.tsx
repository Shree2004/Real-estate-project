import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { bounds, roomSize, type Pt, type UnitLayout } from '@re/shared';
import { useVisit } from '../../store/visit';
import { ACT, QUIET } from '../../components/controls';
import { LegalLine } from '../../components/Legal';
import { PageBar } from '../../components/PageBar';
import { useHome, useMedia } from './hooks';
import { outsideView, roomShots, roomSlugs, spacesOf } from './walk';

// three.js and the room renders only load once someone steps inside.
const Panorama = lazy(() => import('./Panorama'));

const EASE = [0.22, 1, 0.36, 1] as const;

/** The home from above: where you stand and which way you look (--look, set as you turn). */
function WalkMap({ layout, room, at, onPick }: { layout: UnitLayout; room: number; at: Pt; onPick: (i: number) => void }) {
  const all = [...layout.rooms, ...layout.outdoor];
  const b = bounds(all.flatMap((r) => r.outline));
  const pad = 0.5;
  const path = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  const [x, y] = at;
  return (
    <svg viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`} className="block w-full overflow-visible">
      {all.map((r, i) => {
        const indoor = i < layout.rooms.length;
        return (
          <path
            key={i}
            d={path(r.outline)}
            fill={i === room ? 'rgb(240 207 150 / .32)' : indoor ? 'rgb(255 255 255 / .05)' : 'none'}
            stroke="rgb(255 255 255 / .45)"
            strokeWidth={0.25}
            strokeLinejoin="round"
            strokeDasharray={indoor ? undefined : '0.8 0.8'}
            className={i !== room && indoor ? 'cursor-pointer transition-[fill] duration-150 hover:fill-white/20' : ''}
            onClick={() => i !== room && indoor && onPick(i)}
          >
            <title>{r.name}</title>
          </path>
        );
      })}
      <g transform={`translate(${x} ${y})`} className="pointer-events-none">
        <g style={{ transform: 'rotate(var(--look, 0deg))' }}>
          <path d="M0 0 L-5.2 -9 A10.4 10.4 0 0 1 5.2 -9 Z" fill="url(#cone)" />
        </g>
        <circle r="1.3" fill="#f0cf96" stroke="#10141d" strokeWidth="0.5" />
      </g>
      <defs>
        <radialGradient id="cone" cx="0" cy="0" r="10.4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f0cf96" stopOpacity="0.8" />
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
    <div className="flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none]">
      {spacesOf(layout).map((r, i) => (
        <button
          key={i}
          ref={i === room ? active : undefined}
          onClick={() => i !== room && onPick(i)}
          className={`relative h-9 shrink-0 rounded-[8px] px-3 text-[14px] whitespace-nowrap transition-colors duration-150 ${i === room ? 'font-medium text-(--s-ink)' : 'text-(--s-ink2) hover:text-(--s-ink)'}`}
        >
          {i === room && <motion.span layoutId="walk-tab" className="absolute inset-0 rounded-[8px] bg-(--s-pick)" transition={{ duration: 0.3, ease: EASE }} />}
          <span className="relative">{r.name}</span>
        </button>
      ))}
    </div>
  );
}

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
  // Which way you look, for the plan: set straight on the page, sixty times a second.
  const page = useRef<HTMLDivElement>(null);
  const onHeading = useCallback((yaw: number) => page.current?.style.setProperty('--look', `${((yaw * 180) / Math.PI).toFixed(1)}deg`), []);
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
        <div className="absolute inset-0 grid place-items-center text-[14px] text-white/75">
          <span className="flex items-center gap-3">
            <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
            Stepping inside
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
        onHeading={onHeading}
        onSpot={setSpot}
        compact={narrow}
      />
    </Suspense>
  );

  const shade = <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 72%, rgb(5 9 18 / .6))' }} />;
  const visit = (
    <button type="button" onClick={() => useVisit.getState().show(unit.id)} className={ACT}>
      Book a visit
    </button>
  );
  const small = (
    <>
      <span>{phone ? 'Computer-generated view, furniture for illustration only' : 'Computer-generated view. Furniture and décor are for illustration only'}</span>
      <LegalLine className="justify-center text-white/75" />
    </>
  );

  return (
    <div ref={page} className="relative h-full w-full overflow-hidden bg-ink-950">
      <div className="absolute inset-0">{stage}</div>
      {shade}

      <div className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 ${phone ? 'p-3' : 'p-4'}`} style={{ paddingTop: phone ? 'max(0.75rem, env(safe-area-inset-top))' : undefined }}>
        <PageBar
          back={`Back to home ${unit.id} in 3D`}
          onBack={exit}
          title={room.name}
          note={`Home ${unit.id}${phone ? '' : `, ${tower.name}, floor ${unit.floorNumber}`} · ${roomSize(room)}`}
          className={`sheet-still pointer-events-auto ${phone ? 'flex-1' : 'pr-5'}`}
        >
          {phone && visit}
        </PageBar>
        {!phone && (
          <div className="sheet sheet-still pointer-events-auto flex shrink-0 items-center gap-1 rounded-[16px] p-2">
            <button type="button" onClick={share} className={QUIET}>
              {copied ? 'Link copied' : 'Share'}
            </button>
            {visit}
          </div>
        )}
      </div>

      {!phone && (
        <div className="sheet sheet-still absolute top-[88px] right-4 w-[216px] rounded-[16px] p-4">
          <WalkMap layout={layout} room={index} at={spot ?? shots[index]?.at ?? [0, 0]} onPick={teleport} />
          <p className="mt-3 text-[13px] leading-4 text-(--s-ink2)">Tap a room to go there</p>
        </div>
      )}

      <div className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 ${phone ? 'px-3' : 'px-4'}`} style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <div className="sheet sheet-still pointer-events-auto max-w-full rounded-[14px] p-1.5">
          <RoomTabs layout={layout} room={index} onPick={jump} />
        </div>
        <div className="flex flex-col items-center gap-x-4 text-center text-[12px] leading-4 text-white/75 lg:flex-row">{small}</div>
      </div>
    </div>
  );
}
