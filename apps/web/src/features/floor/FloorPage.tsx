import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { floorSummary, nearestOpenFloor, type Project, type Tower } from '@re/shared';
import { NavBar } from '../../components/NavBar';
import { useProject } from '../../data/useProject';
import { FloorPlan, type PlanHome } from './FloorPlan';
import { FloorPanel, HomeCard, MobileSheet, type Home } from './FloorPanel';
import { drawingFor, type FloorDrawing } from './plans';

const EASE = [0.22, 1, 0.36, 1] as const;

function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Largest box of this aspect ratio that fits the element. */
function useFit(aspect: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const w = Math.min(width, height * aspect);
      setSize({ w, h: w / aspect });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);
  return [ref, size] as const;
}

/**
 * Hovered home, with a short grace period on leaving so the pointer can cross
 * from a home to its card (or between list rows) without flicker.
 */
function useHover() {
  const [code, setCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const set = useCallback((c: string | null) => {
    clearTimeout(timer.current);
    if (c) setCode(c);
    else timer.current = setTimeout(() => setCode(null), 220);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [code, set, setCode] as const;
}

function homesOn(project: Project, tower: Tower, n: number): Home[] {
  const s = floorSummary(project, tower.id, n);
  const plate = project.floorPlates.find((p) => p.id === tower.floors[n - 1]?.floorPlateId);
  return s.units.map((u) => {
    const slot = plate?.slots.find((sl) => sl.code === u.slotCode);
    return {
      ...u,
      side: slot?.side ?? '',
      facing: slot?.facing ?? '',
      freeOn: u.status === 'sold' ? nearestOpenFloor(project, tower.id, u.slotCode, n) : null,
    };
  });
}

/** S2 — one floor of a tower as a plan, homes tinted by status. */
export function FloorPage() {
  const project = useProject();
  const { floor } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const phone = useMedia('(max-width: 767px)');

  const tower = project.towers.find((t) => t.id === params.get('tower')) ?? project.towers[0];
  const view = params.get('view');
  const n = Number(floor);
  const valid = Number.isInteger(n) && n >= 1 && n <= tower.floors.length;
  const plateId = valid ? tower.floors[n - 1].floorPlateId : '';
  const plate = project.floorPlates.find((p) => p.id === plateId);
  const drawing: FloorDrawing = drawingFor(plateId);
  const homes = useMemo(() => (valid ? homesOn(project, tower, n) : []), [project, tower, n, valid]);
  const summary = valid ? floorSummary(project, tower.id, n) : null;

  const [hovered, setHovered, setHoveredNow] = useHover();
  // Phones pick with a tap (a second tap opens); desktops follow the pointer.
  const [picked, setPicked] = useState<string | null>(null);
  const active = phone ? picked : hovered;
  const activeHome = homes.find((h) => h.slotCode === active) ?? null;

  // ---- moving about ----
  const query = (t: string = tower.id) => `tower=${t}${view !== null ? `&view=${view}` : ''}`;
  const dir = useRef(0);
  /** Go to another floor; `focus` picks out one home there (the one a sold home pointed to). */
  const goFloor = useCallback(
    (m: number, focus: string | null = null) => {
      if (m < 1 || m > tower.floors.length || m === n) return;
      dir.current = m > n ? 1 : -1;
      setHoveredNow(focus);
      setPicked(focus);
      navigate(`/floor/${m}?${query()}`, { replace: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, tower, view, navigate],
  );
  const openHome = useCallback(
    (h: Home) => {
      if (h.status === 'sold') {
        if (h.freeOn !== null) goFloor(h.freeOn, h.slotCode);
        return;
      }
      navigate(`/unit/${h.id}?${query()}`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goFloor, navigate, tower, view],
  );
  const [leaving, setLeaving] = useState(false);
  const back = useCallback(() => setLeaving(true), []);
  const backTo = view !== null ? `/?view=${view}` : `/?tower=${tower.id}`;
  const finishLeaving = () => navigate(backTo, { state: { fromFloor: n } });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp') goFloor(n + 1);
      else if (e.key === 'ArrowDown') goFloor(n - 1);
      else if (e.key === 'Escape') back();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goFloor, back, n]);

  const pickOnPlan = (code: string) => {
    const h = homes.find((x) => x.slotCode === code);
    if (!h) return;
    if (phone && picked !== code) setPicked(code);
    else openHome(h);
  };

  // ---- the sheet ----
  const aspect = drawing.width / drawing.height;
  const [fitRef, fit] = useFit(aspect);
  const planHomes = useMemo(
    () => Object.fromEntries(homes.map((h): [string, PlanHome] => [h.slotCode, { id: h.id, code: h.slotCode, status: h.status, carpetArea: h.type.carpetArea }])),
    [homes],
  );
  const title = `${tower.name} · Floor ${n} · ${plate?.name ?? ''}`;

  // Hover card beside the home, over the far side of the lobby.
  let cardPos: { left?: number; right?: number; top: number } | null = null;
  const unitDrawn = drawing.units.find((u) => u.code === active);
  if (!phone && unitDrawn && fit.w) {
    const k = fit.w / drawing.width;
    const leftSide = unitDrawn.rect.x + unitDrawn.rect.w / 2 < drawing.width / 2;
    const cy = (unitDrawn.rect.y + unitDrawn.rect.h / 2) * k;
    const top = Math.min(Math.max(cy, 120), fit.h - 120);
    cardPos = leftSide ? { left: (drawing.lobby.x + drawing.lobby.w + 14) * k, top } : { right: fit.w - (drawing.lobby.x - 14) * k, top };
  }

  if (!valid) return <Navigate to={backTo} replace />;

  // Arrives as the tower's zoom ends: the plate lies tilted like seen from the street, then turns flat.
  const tilt = { opacity: 0, rotateX: 52, scale: 0.86, y: 70, filter: 'blur(6px)' };
  const flat = { opacity: 1, rotateX: 0, scale: 1, y: 0, filter: 'blur(0px)' };
  const slide = {
    enter: (d: number) => ({ opacity: 0, y: d * -46 }),
    center: { opacity: 1, y: 0 },
    exit: (d: number) => ({ opacity: 0, y: d * 46 }),
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-900">
      {/* Backdrop: deep blue with the warm light of the floor we flew into. */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(70% 60% at 62% 52%, rgba(240,207,150,.13), transparent 70%), radial-gradient(120% 90% at 50% 0%, #14203a, #0a0f1c 70%)',
        }}
        initial={{ opacity: 0.6, scale: 1.15 }}
        animate={{ opacity: leaving ? 0 : 1, scale: 1 }}
        transition={{ duration: 1.1, ease: EASE }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: 'linear-gradient(rgba(255,255,255,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.5) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(70% 70% at 60% 50%, black, transparent)',
        }}
      />

      <motion.div animate={{ opacity: leaving ? 0 : 1 }} transition={{ duration: 0.4 }}>
        <NavBar project={project} />
      </motion.div>

      {/* The plan sheet. */}
      <div
        className="absolute flex items-center justify-center"
        style={
          phone
            ? { left: 8, right: 8, top: 118, bottom: 'calc(max(0.5rem, env(safe-area-inset-bottom)) + 300px)' }
            : { left: 'clamp(380px, 30vw, 470px)', right: 'clamp(24px, 4vw, 72px)', top: 104, bottom: 40 }
        }
      >
        <div ref={fitRef} className="absolute inset-0" />
        <motion.div
          className="relative"
          style={{ width: fit.w, height: fit.h, transformPerspective: 1600, transformOrigin: '50% 80%' }}
          initial={reduced ? { opacity: 0 } : tilt}
          animate={leaving ? (reduced ? { opacity: 0 } : tilt) : flat}
          transition={leaving ? { duration: 0.65, ease: [0.55, 0, 0.75, 0.2] } : { duration: 1.3, delay: 0.05, ease: [0.25, 0.75, 0.3, 1] }}
          onAnimationComplete={() => leaving && finishLeaving()}
        >
          <div
            className="absolute inset-0 rounded-[22px] shadow-[0_40px_90px_-30px_rgba(0,0,0,.75)]"
            style={{ background: '#f7f5f0', boxShadow: '0 40px 90px -30px rgba(0,0,0,.75), inset 0 0 0 1px rgba(0,0,0,.05)' }}
          />
          <div className="absolute inset-0 overflow-hidden rounded-[22px]">
            <AnimatePresence initial={false} custom={dir.current} mode="popLayout">
              <motion.div
                key={`${tower.id}:${n}`}
                className="absolute inset-0"
                custom={dir.current}
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.45, ease: EASE }}
              >
                <FloorPlan
                  drawing={drawing}
                  homes={planHomes}
                  active={active}
                  compact={phone}
                  title={title}
                  onHover={setHovered}
                  onPick={pickOnPlan}
                />
              </motion.div>
            </AnimatePresence>
          </div>
          <AnimatePresence>
            {cardPos && activeHome && !leaving && (
              <motion.div
                key="card"
                className="absolute z-10 w-[252px] -translate-y-1/2"
                style={cardPos}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.18 }}
                onPointerEnter={() => setHovered(activeHome.slotCode)}
                onPointerLeave={() => setHovered(null)}
              >
                <HomeCard home={activeHome} onOpen={openHome} />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      {summary &&
        (phone ? (
          <MobileSheet
            tower={tower}
            project={project}
            summary={summary}
            homes={homes}
            picked={activeHome}
            onPick={(h) => (picked === h.slotCode ? openHome(h) : setPicked(h.slotCode))}
            onOpen={openHome}
            onFloor={goFloor}
            onBack={back}
            leaving={leaving}
          />
        ) : (
          <FloorPanel
            tower={tower}
            project={project}
            summary={summary}
            plateName={plate?.name ?? ''}
            homes={homes}
            active={active}
            onHover={setHovered}
            onOpen={openHome}
            onFloor={goFloor}
            onBack={back}
            leaving={leaving}
          />
        ))}
    </div>
  );
}
