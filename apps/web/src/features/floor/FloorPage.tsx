import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVisit } from '../../store/visit';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { boxesOf, floorSummary, nearestOpenFloor, type Project, type Tower, type UnitStatus } from '@re/shared';
import { useProject } from '../../data/useProject';
import { PlanArt, PlanOverlay } from './FloorPlan';
import { Backdrop } from '../../components/Backdrop';
import { ACT, QUIET } from '../../components/controls';
import { LegalLine } from '../../components/Legal';
import { PageBar } from '../../components/PageBar';
import { openText } from '../tower/TowerSheet';
import { useMedia } from '../unit/hooks';
import { FloorPager, HomeCard, HomesPanel, Marker, MobileSheet, TowerSwitch, type Home } from './FloorPanel';
import { drawingFor, type FloorDrawing } from './plans';

const EASE = [0.22, 1, 0.36, 1] as const;
const ALL: UnitStatus[] = ['available', 'hold', 'sold'];

/** Largest box of this aspect ratio that fits the element, and the space left beside and above it. */
function useFit(aspect: number) {
  // A callback ref: the phone and desktop layouts each have their own box, and the plan follows whichever is on screen.
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0, spareX: 0, spareY: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const w = Math.min(width, height * aspect);
      setSize({ w, h: w / aspect, spareX: (width - w) / 2, spareY: (height - w / aspect) / 2 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, aspect]);
  return [ref, size] as const;
}

/** The card's size on the page (px), at its fullest. */
const CARD = { w: 264, h: 236 };

/**
 * Where a home's card goes: close by, but not over the home it is about, nor (if it can be
 * helped) over the other homes, the core or the names round the plan. Its top left corner, px.
 */
function besideHome(d: FloorDrawing, code: string, fit: { w: number; h: number; spareX: number; spareY: number }) {
  const k = fit.w / d.width;
  const px = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
  const own = d.units.filter((u) => u.code === code).flatMap((u) => boxesOf(u.outline).map(px));
  const P = d.plate;
  const others = [
    ...d.units.filter((u) => u.code !== code).flatMap((u) => boxesOf(u.outline).map((b) => ({ ...px(b), cost: 2 }))),
    { ...px(d.coreBox), cost: 1 },
    // The names of what lies left and right, and the compass.
    { x: P.x * k - 58, y: fit.h / 2 - 50, w: 30, h: 100, cost: 3 },
    { x: (P.x + P.w) * k + 28, y: fit.h / 2 - 50, w: 30, h: 100, cost: 3 },
    { x: fit.w - 54 * k, y: 0, w: 54 * k, h: 64 * k, cost: 3 },
  ];
  const over = (x: number, y: number, b: { x: number; y: number; w: number; h: number }) =>
    Math.max(0, Math.min(x + CARD.w, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + CARD.h, b.y + b.h) - Math.max(y, b.y));
  const gap = (x: number, y: number) => Math.min(...own.map((b) => Math.hypot(Math.max(0, b.x - x - CARD.w, x - b.x - b.w), Math.max(0, b.y - y - CARD.h, y - b.y - b.h))));
  let best = { left: 0, top: 0 };
  let least = Infinity;
  const right = Math.max(-fit.spareX, fit.w + fit.spareX - CARD.w);
  const bottom = Math.max(-fit.spareY, fit.h + fit.spareY - CARD.h);
  for (let x = -fit.spareX; x <= right; x += 8)
    for (let y = -fit.spareY; y <= bottom; y += 8) {
      let cost = Math.abs(gap(x, y) - 10) * 60;
      for (const b of own) cost += over(x, y, b) * 4;
      for (const b of others) cost += over(x, y, b) * b.cost;
      if (cost < least) [least, best] = [cost, { left: x, top: y }];
    }
  return best;
}

/**
 * The home under the pointer, steadied so its card can be reached: moving off a home keeps
 * its card a moment, crossing another home on the way only switches after a short pause,
 * and nothing changes while the pointer is on the card itself.
 */
function useHover() {
  const [code, setCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cur = useRef<string | null>(null);
  const pinned = useRef(false);
  const apply = useCallback((c: string | null) => {
    cur.current = c;
    setCode(c);
  }, []);
  const set = useCallback(
    (c: string | null) => {
      if (pinned.current) return;
      clearTimeout(timer.current);
      if (c === cur.current) return;
      if (cur.current === null) return apply(c);
      timer.current = setTimeout(() => apply(c), c ? 160 : 450);
    },
    [apply],
  );
  const now = useCallback(
    (c: string | null) => {
      clearTimeout(timer.current);
      pinned.current = false;
      apply(c);
    },
    [apply],
  );
  /** The pointer is on the card (true) or has left it (false). */
  const pin = useCallback(
    (on: boolean) => {
      pinned.current = on;
      clearTimeout(timer.current);
      if (!on) timer.current = setTimeout(() => apply(null), 450);
    },
    [apply],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  return [code, set, now, pin] as const;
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

/** True once the page's first drawing is on screen: frames are coming at their usual pace again. */
function useDrawn(ready: boolean) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!ready || drawn) return;
    const start = performance.now();
    let last = start;
    let steady = 0;
    let id = 0;
    const frame = (now: number) => {
      steady = now - last < 34 ? steady + 1 : 0;
      last = now;
      if (steady >= 5 || now - start > 900) setDrawn(true);
      else id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [ready, drawn]);
  return drawn;
}

/** S2 — one floor of a tower as a plan, with its homes beside it. */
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
  const drawing: FloorDrawing = drawingFor(project, plateId);
  const homes = useMemo(() => (valid ? homesOn(project, tower, n) : []), [project, tower, n, valid]);
  const summary = valid ? floorSummary(project, tower.id, n) : null;

  const [hovered, setHovered, setHoveredNow, pinCard] = useHover();
  // Phones pick with a tap (a second tap opens); desktops follow the pointer.
  const [picked, setPicked] = useState<string | null>(null);
  const active = phone ? picked : hovered;
  const activeHome = homes.find((h) => h.slotCode === active) ?? null;
  const [listed, setListed] = useState(true);

  // ---- filters ----
  const [shown, setShown] = useState<Set<UnitStatus>>(() => new Set(ALL));
  const [types, setTypes] = useState<Set<string>>(() => new Set());
  const toggle = <T,>(set: Set<T>, v: T) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    return next;
  };
  const dimmed = useMemo(() => new Set(homes.filter((h) => !shown.has(h.status) || (types.size > 0 && !types.has(h.unitTypeId))).map((h) => h.slotCode)), [homes, shown, types]);
  const typeChips = useMemo(() => {
    const seen = new Map<string, string>();
    for (const h of homes) seen.set(h.unitTypeId, h.type.name);
    return [...seen].map(([id, name]) => ({ id, name, on: types.has(id) }));
  }, [homes, types]);

  // ---- moving about ----
  const viewFor = (t: Tower) => {
    const i = project.views?.findIndex((v) => v.towerId === t.id) ?? -1;
    return i >= 0 ? String(i) : view;
  };
  const query = (t: Tower = tower) => {
    const v = t.id === tower.id ? view : viewFor(t);
    return `tower=${t.id}${v !== null ? `&view=${v}` : ''}`;
  };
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
  const goTower = (t: Tower) => {
    if (t.id === tower.id) return;
    dir.current = 0;
    setHoveredNow(null);
    setPicked(null);
    navigate(`/floor/${Math.min(n, t.floors.length)}?${query(t)}`, {
      replace: true,
    });
  };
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
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || useVisit.getState().open) return;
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

  // ---- the plan ----
  const aspect = drawing.width / drawing.height;
  const [fitRef, fit] = useFit(aspect);
  const status = useMemo(() => Object.fromEntries(homes.map((h) => [h.slotCode, h.status])), [homes]);
  const k = fit.w / drawing.width;

  const cardPos = useMemo(() => (!phone && active && fit.w ? besideHome(drawing, active, fit) : null), [phone, active, fit, drawing]);

  const drawn = useDrawn(fit.w > 0);

  if (!valid) return <Navigate to={backTo} replace />;

  // Arrives as the tower's zoom ends: the plate lies tilted like seen from the street, then turns flat.
  // It is drawn before it moves (all but clear, so the browser does draw it): the first drawing
  // takes a moment, and would hold up the first frames of the turn.
  const tilt = { opacity: 0.01, rotateX: 50, scale: 0.86, y: 60 };
  const away = { ...tilt, opacity: 0 };
  const flat = { opacity: 1, rotateX: 0, scale: 1, y: 0 };
  const slide = {
    enter: (d: number) => ({ opacity: 0, y: d * -40, scale: d ? 1 : 0.97 }),
    center: { opacity: 1, y: 0, scale: 1 },
    exit: (d: number) => ({ opacity: 0, y: d * 40, scale: d ? 1 : 1.02 }),
  };

  const plan = (
    <motion.div
      className="relative"
      style={{
        width: fit.w,
        height: fit.h,
        transformPerspective: 1600,
        transformOrigin: '50% 80%',
      }}
      initial={reduced ? { opacity: 0 } : tilt}
      animate={leaving ? (reduced ? { opacity: 0 } : away) : drawn ? flat : reduced ? { opacity: 0 } : tilt}
      transition={leaving ? { duration: 0.6, ease: [0.55, 0, 0.75, 0.2] } : { duration: 1.3, delay: 0.1, ease: [0.25, 0.75, 0.3, 1] }}
      onAnimationComplete={() => leaving && finishLeaving()}
    >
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
          <PlanArt drawing={drawing} k={k} status={status} />
          <PlanOverlay drawing={drawing} dimmed={dimmed} active={active} onHover={setHovered} onPick={pickOnPlan} />
          {homes.map((h) => {
            const u = drawing.units.find((x) => x.code === h.slotCode);
            if (!u) return null;
            return (
              <div
                key={h.id}
                className="absolute"
                style={{
                  left: `${(u.badge.x / drawing.width) * 100}%`,
                  top: `${(u.badge.y / drawing.height) * 100}%`,
                }}
              >
                <Marker h={h} on={active === h.slotCode} dim={dimmed.has(h.slotCode)} small={k < 0.62} onHover={setHovered} onPick={(x) => pickOnPlan(x.slotCode)} />
              </div>
            );
          })}
        </motion.div>
      </AnimatePresence>
      <AnimatePresence>
        {cardPos && activeHome && !leaving && (
          <motion.div
            key="card"
            className="absolute z-10 w-[264px]"
            style={cardPos}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            onPointerEnter={() => pinCard(true)}
            onPointerLeave={() => pinCard(false)}
          >
            <HomeCard home={activeHome} onOpen={openHome} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );

  const bar = (
    <PageBar
      back="Back to the tower"
      onBack={back}
      title={`Floor ${n}`}
      note={`${tower.name}${summary ? `, ${openText(summary).toLowerCase().split(',')[0]}` : ''}`}
      className={phone ? 'flex-1' : 'shrink-0'}
    >
      {phone && <TowerSwitch towers={project.towers} tower={tower} onPick={goTower} short />}
      <FloorPager n={n} total={tower.floors.length} onFloor={goFloor} />
    </PageBar>
  );

  if (phone) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-ink-950">
        <Backdrop />
        <motion.div
          className="absolute inset-x-3 top-3 z-20 flex"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
          initial={{ opacity: 0.01 }}
          animate={{ opacity: leaving ? 0 : 1 }}
          transition={{ duration: 0.5, delay: leaving ? 0 : 0.3 }}
        >
          {bar}
        </motion.div>
        <div className="absolute inset-x-2 top-[66px]" style={{ bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 280px)' }}>
          <div ref={fitRef} className="absolute inset-0" />
          <div className="absolute inset-0 flex items-center justify-center">{plan}</div>
        </div>
        <LegalLine className="absolute inset-x-4 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+236px)] justify-center text-white/75" />
        <MobileSheet homes={homes} picked={activeHome} onPick={(h) => (picked === h.slotCode ? openHome(h) : setPicked(h.slotCode))} onOpen={openHome} leaving={leaving} />
      </div>
    );
  }

  const fade = { initial: { opacity: 0.01 }, animate: { opacity: leaving ? 0 : 1 }, transition: { duration: 0.5, ease: EASE, delay: leaving ? 0.1 : 0.15 } };
  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <Backdrop />

      {/* The plan is the page; everything else floats at its edges. */}
      <div className={`absolute top-[88px] right-6 bottom-6 transition-[left] duration-500 ease-(--ease-out-soft) ${listed ? 'left-[328px] lg:left-[384px]' : 'left-6'}`}>
        <div ref={fitRef} className="absolute inset-0" />
        <div className="absolute inset-0 flex items-center justify-center">{plan}</div>
      </div>

      <motion.div {...fade} className="pointer-events-none absolute inset-y-4 left-4 z-10 flex w-[296px] flex-col gap-3 [&>*]:pointer-events-auto lg:w-[344px]">
        {bar}
        {listed ? (
          <aside className="sheet scroll-sheet min-h-0 overflow-y-auto rounded-[20px]">
            <div className="flex items-center justify-between border-b border-(--s-line) py-2 pr-2 pl-5">
              <h2 className="text-[15px] font-medium">Homes on this floor</h2>
              <button type="button" onClick={() => setListed(false)} className={`${QUIET} px-3 font-normal text-(--s-ink2) hover:text-(--s-ink)`}>
                Hide
              </button>
            </div>
            <HomesPanel
              homes={homes}
              active={active}
              dimmed={dimmed}
              types={typeChips}
              shown={shown}
              onHover={setHovered}
              onOpen={openHome}
              onTypes={(ids) => setTypes(new Set(ids))}
              onToggleStatus={(st) => setShown((s) => toggle(s, st))}
            />
          </aside>
        ) : (
          <button type="button" onClick={() => setListed(true)} className="sheet h-11 self-start rounded-[12px] px-4 text-[15px] font-medium">
            Show the homes
          </button>
        )}
        {listed && (
          <div className="mt-auto shrink-0 px-2 text-[12px] leading-4 text-white/75 [@media(max-height:520px)]:hidden">
            {project.demo && <p>Prices and availability are made up</p>}
            <LegalLine className="" />
          </div>
        )}
      </motion.div>

      <motion.div {...fade} className="sheet absolute top-4 right-4 z-10 flex items-center gap-1 rounded-[16px] p-2">
        <TowerSwitch towers={project.towers} tower={tower} onPick={goTower} />
        <button type="button" onClick={() => useVisit.getState().show()} className={`${ACT} ml-1`}>
          Book a visit
        </button>
      </motion.div>
    </div>
  );
}
