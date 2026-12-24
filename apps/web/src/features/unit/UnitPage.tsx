import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Navigate, useNavigate } from 'react-router-dom';
import { nearestOpenFloor, roomSize } from '@re/shared';
import { useVisit } from '../../store/visit';
import { useHome, useMedia } from './hooks';
import { Person } from './icons';
import { Pegman } from './Pegman';
import { roomSlugs, sidesOf } from './walk';
import { HomeHeader, HomeSections, HomeTabs, MiniPlan, type HomeInfo } from './UnitPanel';
import type { ViewCommand, ViewMove } from './Dollhouse';

// three.js only loads once someone opens a home.
const Dollhouse = lazy(() => import('./Dollhouse'));

const EASE = [0.22, 1, 0.36, 1] as const;

function Tool({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-9 min-w-9 place-items-center rounded-lg px-2 text-[12px] font-semibold transition-colors ${
        on ? 'bg-white/[0.12] text-white' : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

const Turn = ({ flip }: { flip?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" style={{ transform: flip ? 'scaleX(-1)' : undefined }}>
    <path d="M3 8a5 5 0 1 0 1.6-3.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M2.6 2.2v2.6h2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Loading() {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="flex items-center gap-3 text-[12px] text-white/60">
        <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
        Building the home in 3D…
      </div>
    </div>
  );
}

/** S3 — one home in 3D, with its details. */
export function UnitPage() {
  const navigate = useNavigate();
  const phone = useMedia('(max-width: 767px)');
  const { project, unit, tower, slot, type, layout, query, edges } = useHome();
  const id = unit?.id;

  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [command, setCommand] = useState<ViewCommand | null>(null);
  const [mode, setMode] = useState<'angle' | 'top'>('angle');
  const [heading, setHeading] = useState(0);
  const [copied, setCopied] = useState(false);
  const [carrying, setCarrying] = useState(false);
  const pickRef = useRef<((x: number, y: number) => number | null) | null>(null);
  const n = useRef(0);
  const send = (c: ViewMove) => setCommand({ ...c, n: ++n.current });
  const walkTimer = useRef(0);

  // A new home starts fresh, and a walk-in started on the old one is called off.
  useEffect(() => {
    setHovered(null);
    setSelected(null);
    setCommand(null);
    setMode('angle');
    return () => {
      clearTimeout(walkTimer.current);
      walkTimer.current = 0;
    };
  }, [id]);

  if (!unit || !tower || !type || !layout) return <Navigate to="/" replace />;

  const rooms = [...layout.rooms, ...layout.outdoor];
  const freeOn = unit.status === 'sold' ? nearestOpenFloor(project, tower.id, unit.slotCode, unit.floorNumber) : null;
  const info: HomeInfo = { unit, type, towerName: tower.name, side: slot?.side ?? '', facing: slot?.facing ?? '', freeOn };
  const neighbours = project.units.filter((u) => u.towerId === tower.id && u.floorNumber === unit.floorNumber);
  const at = neighbours.findIndex((u) => u.id === unit.id);
  const goHome = (d: number) => {
    const next = neighbours[(at + d + neighbours.length) % neighbours.length];
    navigate(`/unit/${next.id}?${query}`, { replace: true });
  };
  const back = () => navigate(`/floor/${unit.floorNumber}?${query}`);
  const goFree = () => {
    const there = project.units.find((u) => u.towerId === tower.id && u.floorNumber === freeOn && u.slotCode === unit.slotCode);
    if (there) navigate(`/unit/${there.id}?${query}`, { replace: true });
  };
  const pick = (i: number | null) => {
    // A click on empty space with nothing picked leaves the view as it is.
    if (i === null && selected === null) return;
    setSelected(i);
    // Letting go of a room in the top view stays in the top view.
    send(i === null && mode === 'top' ? { type: 'top' } : { type: 'room', index: i });
    if (i !== null) setMode('angle');
  };
  // Glide into the room, then step inside it.
  const walk = (i: number) => {
    // Balconies are seen from the room behind their glass doors: step into that room instead.
    if (i >= layout.rooms.length) {
      const slider = layout.openings.find((o) => o.kind === 'slider' && sidesOf(layout, o).includes(i));
      const into = slider ? sidesOf(layout, slider).find((r) => r >= 0 && r < layout.rooms.length) : undefined;
      if (into === undefined) return;
      i = into;
    }
    const go = () => navigate(`/unit/${unit.id}/walk/${roomSlugs(layout)[i]}?${query}`);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
    if (walkTimer.current) return;
    pick(i);
    walkTimer.current = window.setTimeout(() => {
      walkTimer.current = 0;
      go();
    }, 750);
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };
  const active = hovered ?? selected;
  const picked = selected !== null ? rooms[selected] : null;

  const stage = (
    <div className="absolute inset-0">
      <Suspense fallback={<Loading />}>
        <Dollhouse
          key={unit.id}
          layout={layout}
          edges={edges}
          hovered={hovered}
          selected={selected}
          onHover={setHovered}
          onSelect={pick}
          command={command}
          onHeading={setHeading}
          compact={phone}
          onWalk={walk}
          seeking={carrying}
          pickRef={pickRef}
        />
      </Suspense>
    </div>
  );

  // Tap the figure: step into the picked room, else the living room.
  const living = Math.max(0, layout.rooms.findIndex((r) => r.kind === 'living'));
  const pegman = (
    <Pegman
      compact={phone}
      pickAt={(x, y) => pickRef.current?.(x, y) ?? null}
      onCarry={setCarrying}
      onOver={setHovered}
      onDrop={walk}
      onTap={() => walk(selected !== null && selected < layout.rooms.length ? selected : living)}
    />
  );

  const viewTools = (
    <div className="flex items-center gap-0.5 rounded-xl border border-white/10 bg-white/[0.04] p-0.5">
      <Tool label="3D view" on={mode === 'angle'} onClick={() => (setMode('angle'), setSelected(null), send({ type: 'angle' }))}>
        3D
      </Tool>
      <Tool label="Top view" on={mode === 'top'} onClick={() => (setMode('top'), setSelected(null), send({ type: 'top' }))}>
        Top
      </Tool>
      {/* On tablets the toolbar is narrow: turn by dragging there. */}
      <span className="contents md:max-lg:hidden">
        <span className="mx-0.5 h-5 w-px bg-white/10" />
        <Tool label="Turn left" onClick={() => send({ type: 'turn', by: Math.PI / 4 })}>
          <Turn />
        </Tool>
        <Tool label="Turn right" onClick={() => send({ type: 'turn', by: -Math.PI / 4 })}>
          <Turn flip />
        </Tool>
      </span>
    </div>
  );

  const compass = (
    <div className="glass grid size-12 place-items-center rounded-full" title="North">
      <svg width="30" height="30" viewBox="-15 -15 30 30" style={{ transform: `rotate(${(-heading * 180) / Math.PI}deg)` }}>
        <path d="M0 -11 L4 2 L0 0 L-4 2 Z" fill="#f0cf96" />
        <path d="M0 11 L4 -2 L0 0 L-4 -2 Z" fill="rgba(255,255,255,.35)" />
        <text y={-12.5} textAnchor="middle" fontSize={6} fontWeight={700} fill="#fff" opacity={0.75}>
          N
        </text>
      </svg>
    </div>
  );

  const roomChip = (
    <AnimatePresence>
      {picked && (
        <motion.div
          key={selected}
          className="glass-strong flex items-center gap-3 rounded-2xl py-2.5 pr-2.5 pl-4"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.25 }}
        >
          <span className="leading-tight">
            <span className="block text-[13.5px] font-semibold text-white">{picked.name}</span>
            <span className="block text-[11px] text-white/55 tabular-nums">{roomSize(picked)}</span>
          </span>
          {selected !== null && selected < layout.rooms.length ? (
            <button
              onClick={() => walk(selected)}
              className="flex h-9 items-center gap-2 rounded-lg bg-brass-400 px-3 text-[12px] font-bold text-ink-950 transition-colors hover:bg-brass-300"
            >
              <Person size={13} /> Walk through
            </button>
          ) : (
            <span className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white/55">Open to the sky</span>
          )}
          <button onClick={() => pick(null)} aria-label="Back to the whole home" className="grid size-8 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white">
            ✕
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const backdrop = (
    <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(90% 70% at 70% 30%, #17223a, #080d18 75%)' }} />
  );

  if (phone) {
    return (
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-ink-950">
        {backdrop}
        <div className="relative z-10 flex items-center gap-2 px-3 pt-3">
          <button onClick={back} aria-label={`Back to floor ${unit.floorNumber}`} className="glass grid size-10 shrink-0 place-items-center rounded-full text-white">
            ←
          </button>
          <div className="min-w-0 flex-1 text-center leading-tight">
            <p className="font-display text-[18px] text-white">Home {unit.id}</p>
            <p className="text-[10.5px] text-white/55">
              {tower.name} · Floor {unit.floorNumber}
            </p>
          </div>
          <div className="flex gap-1">
            <button aria-label="Previous home" onClick={() => goHome(-1)} className="glass grid size-10 place-items-center rounded-full text-white">
              ‹
            </button>
            <button aria-label="Next home" onClick={() => goHome(1)} className="glass grid size-10 place-items-center rounded-full text-white">
              ›
            </button>
          </div>
        </div>
        <div className="relative h-[46%] shrink-0">
          {stage}
          <div className="absolute inset-x-3 bottom-2 flex items-end justify-between">
            {viewTools}
            <div className="flex items-center gap-2">
              {pegman}
              <div className="scale-90">{compass}</div>
            </div>
          </div>
          <div className="pointer-events-auto absolute inset-x-3 top-2 flex justify-center">{roomChip}</div>
        </div>
        <motion.div
          className="glass-strong relative z-10 mx-2 mb-2 flex min-h-0 flex-1 flex-col rounded-[22px] p-4"
          style={{ marginBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2, ease: EASE }}
        >
          <HomeHeader info={info} compact />
          <div className="mt-4 flex min-h-0 flex-1 flex-col">
            <HomeTabs info={info} rooms={rooms} active={active} onHover={() => {}} onPick={pick} onFreeFloor={goFree} />
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      {backdrop}
      <motion.div
        className="absolute inset-3 flex overflow-hidden rounded-[28px] border border-white/[0.07] lg:inset-4"
        style={{ background: 'linear-gradient(160deg, #111b30, #0a1120 70%)', boxShadow: '0 40px 120px -40px rgba(0,0,0,.8)' }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5 }}
      >
        <motion.aside
          className="flex w-[320px] shrink-0 flex-col border-r border-white/[0.07] p-4"
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.2, ease: EASE }}
        >
          <button
            onClick={back}
            className="group mt-1 mb-4 flex items-center gap-2 self-start px-1 text-[10.5px] font-semibold tracking-[0.2em] text-white/70 uppercase transition-colors hover:text-brass-300"
          >
            <span className="transition-transform duration-300 group-hover:-translate-x-0.5">←</span> Back to floor {unit.floorNumber}
          </button>
          <HomeSections info={info} rooms={rooms} active={active} onHover={setHovered} onPick={(i) => pick(i === selected ? null : i)} onFreeFloor={goFree} />
        </motion.aside>

        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className="flex h-[72px] shrink-0 items-center gap-2 px-4 lg:gap-4 lg:px-6">
            <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
              <button aria-label="Previous home on this floor" onClick={() => goHome(-1)} className="grid size-8 place-items-center rounded-lg text-white/70 hover:bg-white/[0.08] hover:text-white">
                ‹
              </button>
              <span className="px-1 text-[12.5px] whitespace-nowrap text-white/60 lg:px-2">
                <span className="hidden lg:inline">Home </span>
                <span className="font-display text-[17px] text-white">{unit.id}</span>
                <span className="hidden text-white/40 xl:inline">
                  {' '}
                  · {at + 1} of {neighbours.length} on floor {unit.floorNumber}
                </span>
              </span>
              <button aria-label="Next home on this floor" onClick={() => goHome(1)} className="grid size-8 place-items-center rounded-lg text-white/70 hover:bg-white/[0.08] hover:text-white">
                ›
              </button>
            </div>
            {viewTools}
            <div className="ml-auto flex shrink-0 items-center gap-2 lg:gap-3">
              <button
                onClick={share}
                aria-label={copied ? 'Link copied' : 'Share this home'}
                className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-medium text-white/85 transition-colors hover:border-white/20 lg:px-3.5"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" className="text-white/60">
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
            </div>
          </div>
          <div
            className="relative mx-5 mb-5 min-h-0 flex-1 overflow-hidden rounded-[22px] border border-white/[0.06]"
            style={{ background: 'radial-gradient(85% 80% at 50% 40%, #223050, #0d1423 78%)' }}
          >
            {stage}
            <p className="pointer-events-none absolute top-4 right-16 left-5 text-[11px] text-white/40 [@media(max-height:500px)]:hidden">Drag to turn · scroll to zoom · tap a floor circle or drag the figure in to step inside</p>
            <div className="absolute top-4 right-4">{compass}</div>
            <MiniPlan className="absolute bottom-4 left-4 w-[190px] [@media(max-height:500px)]:hidden" layout={layout} active={active} onHover={setHovered} onPick={(i) => pick(i === selected ? null : i)} />
            <div className="absolute inset-x-0 bottom-5 flex justify-center">{roomChip}</div>
            <div className="absolute right-4 bottom-4">{pegman}</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
