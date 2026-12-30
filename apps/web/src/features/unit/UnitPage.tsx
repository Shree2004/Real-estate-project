import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Navigate, useNavigate } from 'react-router-dom';
import { nearestOpenFloor, roomSize } from '@re/shared';
import { Backdrop } from '../../components/Backdrop';
import { ACT, QUIET } from '../../components/controls';
import { IconButton, PageBar, Segment } from '../../components/PageBar';
import { useVisit } from '../../store/visit';
import { useHome, useMedia } from './hooks';
import { Pegman } from './Pegman';
import { roomSlugs, sidesOf } from './walk';
import { HomePanel, MiniPlan, type HomeInfo } from './UnitPanel';
import type { ViewCommand, ViewMove } from './Dollhouse';

// three.js only loads once someone opens a home.
const Dollhouse = lazy(() => import('./Dollhouse'));

const EASE = [0.22, 1, 0.36, 1] as const;

function Loading() {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="flex items-center gap-3 text-[14px] text-white/75">
        <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
        Building the home in 3D
      </div>
    </div>
  );
}

/** S3 — one home in 3D, with its details. */
export function UnitPage() {
  const navigate = useNavigate();
  const phone = useMedia('(max-width: 767px)');
  // Tablets: no room for the little plan beside the 3D home.
  const wide = useMedia('(min-width: 1100px)');
  const { project, unit, tower, slot, type, layout, query, edges } = useHome();
  const id = unit?.id;

  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [command, setCommand] = useState<ViewCommand | null>(null);
  const [mode, setMode] = useState<'angle' | 'top'>('angle');
  const [heading, setHeading] = useState(0);
  const [copied, setCopied] = useState(false);
  const [carrying, setCarrying] = useState(false);
  // On a phone the rooms wait behind an arrow, so that the 3D home has the screen.
  const [listed, setListed] = useState(false);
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
          compact={!wide}
          onWalk={walk}
          seeking={carrying}
          pickRef={pickRef}
        />
      </Suspense>
    </div>
  );

  // Tap the figure: step into the picked room, else the living room.
  const living = Math.max(0, layout.rooms.findIndex((r) => r.kind === 'living' && !/dining/i.test(r.name)));
  const start = () => walk(selected !== null && selected < layout.rooms.length ? selected : living);
  const pegman = <Pegman compact={!wide} pickAt={(x, y) => pickRef.current?.(x, y) ?? null} onCarry={setCarrying} onOver={setHovered} onDrop={walk} onTap={start} />;

  const viewTools = (
    <div className="sheet sheet-still pointer-events-auto flex items-center rounded-[14px] p-1.5">
      <Segment
        id="home-view"
        options={[
          { value: 'angle', label: '3D', name: '3D view' },
          { value: 'top', label: 'From above' },
        ]}
        value={mode}
        onPick={(m) => {
          setMode(m);
          setSelected(null);
          send({ type: m });
        }}
      />
      {/* (On the smallest phones one way round is enough; a finger turns it too.) */}
      <span className="contents max-[359px]:hidden">
        <span className="mx-1.5 h-5 w-px bg-(--s-line)" />
        <IconButton sign="turnLeft" label="Turn left" onClick={() => send({ type: 'turn', by: Math.PI / 4 })} />
      </span>
      <IconButton sign="turnRight" label="Turn right" onClick={() => send({ type: 'turn', by: -Math.PI / 4 })} />
      {/* Which way is north. */}
      <span role="img" aria-label="Which way is north" title="North" className="mr-2 ml-1 flex items-center gap-1 text-[14px] text-(--s-ink2) max-[389px]:hidden">
        N
        <svg viewBox="-9 -9 18 18" className="size-[18px]" style={{ transform: `rotate(${(-heading * 180) / Math.PI}deg)` }}>
          <path d="M0 -8 L5 6.5 L0 3.6 L-5 6.5 Z" fill="#f0cf96" />
        </svg>
      </span>
    </div>
  );

  const roomChip = (
    <AnimatePresence>
      {picked && (
        <motion.div
          key={selected}
          className="sheet sheet-still pointer-events-auto flex items-center gap-2 rounded-[16px] p-2 pl-4"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.25 }}
        >
          <span className="mr-2">
            <span className="block text-[15px] leading-5 font-medium">{picked.name}</span>
            <span className="block text-[13px] leading-4 text-(--s-ink2) tabular-nums">{roomSize(picked)}</span>
          </span>
          {selected !== null && selected < layout.rooms.length && (
            <button type="button" onClick={() => walk(selected)} className={ACT}>
              Step inside
            </button>
          )}
          <IconButton sign="close" label="Back to the whole home" onClick={() => pick(null)} />
        </motion.div>
      )}
    </AnimatePresence>
  );

  const bar = (
    <PageBar back={`Back to floor ${unit.floorNumber}`} onBack={back} title={`Home ${unit.id}`} note={`${tower.name}, floor ${unit.floorNumber}`} className="shrink-0">
      <IconButton sign="left" label="Previous home on this floor" onClick={() => goHome(-1)} />
      <IconButton sign="right" label="Next home on this floor" onClick={() => goHome(1)} />
    </PageBar>
  );
  const panel = <HomePanel info={info} rooms={rooms} active={active} picked={selected} onHover={phone ? () => {} : setHovered} onPick={(i) => pick(i === selected ? null : i)} onWalk={start} onFreeFloor={goFree} fold={phone ? { open: listed, onFold: () => setListed(!listed) } : undefined} />;

  if (phone) {
    return (
      <div className="relative flex h-full w-full flex-col gap-2 overflow-hidden bg-ink-950 px-3" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <Backdrop />
        <div className="relative z-10">{bar}</div>
        {/* (Its new height at once, not step by step: the 3D home is drawn again for each.) */}
        <div className={`relative -mx-3 min-h-0 ${listed ? 'h-[38%] shrink-0' : 'flex-1'}`}>
          {stage}
          <div className="pointer-events-none absolute inset-x-3 bottom-1 flex items-center justify-between">
            {viewTools}
            <div className="pointer-events-auto">{pegman}</div>
          </div>
          <div className="pointer-events-none absolute inset-x-3 top-1 flex justify-center">{roomChip}</div>
        </div>
        <motion.div layout="position" className={`sheet relative z-10 flex min-h-0 flex-col rounded-[20px] ${listed ? 'flex-1' : 'shrink-0'}`} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.2, ease: EASE, layout: { duration: 0.35, ease: EASE } }}>
          {panel}
        </motion.div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <Backdrop />
      <div className="absolute inset-y-0 right-0 left-[312px] lg:left-[360px]">
        {stage}
        <p className="pointer-events-none absolute top-8 left-6 hidden text-[14px] text-white/75 xl:block">Drag to turn, scroll to zoom</p>
        <div className="pointer-events-none absolute inset-x-4 bottom-4 flex flex-col items-center gap-3">
          {roomChip}
          {viewTools}
        </div>
        <div className="absolute right-4 bottom-4">{pegman}</div>
        {wide && <MiniPlan className="absolute bottom-4 left-4 w-[190px] [@media(max-height:560px)]:hidden" layout={layout} active={active} onHover={setHovered} onPick={(i) => pick(i === selected ? null : i)} />}
      </div>

      <motion.div
        className="absolute inset-y-4 left-4 z-10 flex w-[296px] flex-col gap-3 lg:w-[344px]"
        initial={{ opacity: 0, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5, delay: 0.1, ease: EASE }}
      >
        {bar}
        <aside className="sheet flex min-h-0 flex-col rounded-[20px]">{panel}</aside>
      </motion.div>

      <div className="sheet absolute top-4 right-4 z-10 flex items-center gap-1 rounded-[16px] p-2">
        <button type="button" onClick={share} className={QUIET}>
          {copied ? 'Link copied' : 'Share'}
        </button>
        <button type="button" onClick={() => useVisit.getState().show(unit.id)} className={ACT}>
          Book a visit
        </button>
      </div>
    </div>
  );
}
