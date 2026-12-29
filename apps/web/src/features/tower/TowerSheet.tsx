import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { floorSummary, formatArea, formatINR, type FloorSummary, type Project, type Tower, type UnitStatus } from '@re/shared';
import { useViewer } from '../../store/viewer';
import { ACT } from '../../components/controls';
import { TimeToggle } from './TimeToggle';
import { LegalLine } from '../../components/Legal';

const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.16 } };

/**
 * The floor to show: the hovered one, else the last one hovered, so its details stay after the
 * pointer moves off the building. A click off the building, or turning to another tower, brings
 * back the tower's own summary.
 */
function useShownFloor(towerId: string) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const last = useViewer((s) => s.detailsFloor);
  const clear = useViewer((s) => s.clearDetails);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    clear();
  }, [towerId, clear]);
  return hovered ?? last;
}

/** What a tower has to offer, by home type: how many are open, and from what price; and a floor worth starting with. */
function useOffer(project: Project, tower: Tower) {
  return useMemo(() => {
    const mine = project.units.filter((u) => u.towerId === tower.id);
    const open = mine.filter((u) => u.status === 'available');
    const types = project.unitTypes
      .map((type) => {
        const all = mine.filter((u) => u.unitTypeId === type.id);
        const free = all.filter((u) => u.status === 'available');
        return { type, total: all.length, open: free.length, from: free.length ? Math.min(...free.map((u) => u.price)) : null };
      })
      .filter((t) => t.total > 0)
      .sort((a, b) => b.type.carpetArea - a.type.carpetArea);
    const floors = tower.floors
      .map((f) => ({ n: f.number, homes: mine.filter((u) => u.floorNumber === f.number).sort((a, b) => a.id.localeCompare(b.id)) }))
      .sort((a, b) => b.n - a.n);
    // The highest of the floors with the most homes open.
    const free = (f: (typeof floors)[number]) => f.homes.filter((u) => u.status === 'available').length;
    const best = floors.reduce((a, b) => (free(b) > free(a) ? b : a));
    return { total: mine.length, open: open.length, from: open.length ? Math.min(...open.map((u) => u.price)) : null, types, floors, best: best.n };
  }, [project, tower]);
}
type Offer = ReturnType<typeof useOffer>;

export const openText = (s: FloorSummary) =>
  s.available ? `${s.available} of ${s.total} open` : s.units.some((u) => u.status === 'hold') ? 'None open, some on hold' : 'Sold out';

const TAKEN: Record<Exclude<UnitStatus, 'available'>, string> = { hold: 'On hold', sold: 'Sold' };

const COLOUR: Record<UnitStatus, string> = { available: 'var(--color-status-available)', hold: 'var(--color-status-hold)', sold: 'rgb(255 255 255 / 0.22)' };

/** The homes on a floor, each with its status down its edge; the open ones lead straight into the home. */
function Homes({ s, query, compact = false }: { s: FloorSummary; query: string; compact?: boolean }) {
  return (
    <ul className={compact ? '' : 'space-y-1.5'}>
      {s.units.map((u) => {
        const open = u.status === 'available';
        const line = (
          <>
            <span className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: COLOUR[u.status] }} />
            <span className={`min-w-0 flex-1 ${open ? '' : 'text-(--s-mute)'}`}>
              <span className="block text-[15px] leading-5 font-medium tabular-nums">{u.id}</span>
              <span className={`block truncate text-[13px] leading-4 ${open ? 'text-(--s-ink2)' : ''}`}>
                {u.type.name}, {formatArea(u.type.carpetArea)}
              </span>
            </span>
            <span className={`text-[15px] tabular-nums ${open ? 'font-medium' : 'text-(--s-mute)'}`}>{u.status === 'available' ? formatINR(u.price) : TAKEN[u.status]}</span>
          </>
        );
        const row = 'flex h-12 items-center gap-3 rounded-[10px] pr-3 pl-2';
        return (
          <li key={u.id}>
            {open ? (
              <Link to={`/unit/${u.id}?${query}`} className={`${row} group/home bg-(--s-raise) transition-colors duration-150 hover:bg-(--s-pick)`} aria-label={`Home ${u.id}, ${u.type.name}, ${formatINR(u.price)}`}>
                {line}
              </Link>
            ) : (
              <div className={row}>{line}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The tower in small, a row of windows to a floor and a window to a home: lit where the home is
 * open. Pointing at it picks the floor, as on the building itself.
 */
function Windows({ offer, floor, onPick, onOpen }: { offer: Offer; floor: number | null; onPick: (n: number | null) => void; onOpen: (n: number) => void }) {
  const { floors } = offer;
  const across = Math.max(...floors.map((f) => f.homes.length));
  const [W, H] = [across * 10 + 4, floors.length * 10 + 2];
  const grid = useMemo(
    () => floors.map((f, i) => f.homes.map((u, k) => <rect key={u.id} x={3 + k * 10} y={2 + i * 10} width={8} height={7} rx={1} fill={COLOUR[u.status]} />)),
    [floors],
  );
  const at = floor === null ? -1 : floors.findIndex((f) => f.n === floor);
  const pick = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return floors[Math.min(floors.length - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * floors.length)))].n;
  };
  return (
    <div
      className="relative h-full w-full cursor-pointer"
      onPointerMove={(e) => onPick(pick(e))}
      onPointerLeave={() => onPick(null)}
      onClick={() => floor !== null && onOpen(floor)}
      aria-hidden
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <rect x={0} y={0} width={W} height={H} rx={2} fill="rgb(6 9 16 / 0.55)" />
        <g opacity={at < 0 ? 1 : 0.5}>{grid}</g>
        {at >= 0 && (
          <g>
            <rect x={-3} y={at * 10} width={W + 6} height={11} rx={2} fill="var(--s-accent)" />
            {floors[at].homes.map((u, k) => (
              <rect key={u.id} x={3 + k * 10} y={2 + at * 10} width={8} height={7} rx={1} fill={u.status === 'sold' ? '#6f6a5e' : u.status === 'hold' ? '#a85f12' : '#0f7a58'} />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

/** A number that rolls up or down to the next. */
function Roll({ value, className }: { value: number; className: string }) {
  const last = useRef(value);
  const up = value >= last.current;
  useEffect(() => {
    last.current = value;
  }, [value]);
  return (
    <span className={`relative inline-block ${className}`} style={{ clipPath: 'inset(-0.12em -0.1em)' }}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={value} className="inline-block" initial={{ y: up ? '60%' : '-60%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: up ? '-60%' : '60%', opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const BIG = 'mt-4 font-display text-[92px] leading-[0.86] tracking-[-0.025em] text-(--s-accent) tabular-nums short:text-[82px]';

/** The two figures people ask for first. */
const Pair = ({ area, price }: { area: number; price: number | null }) => (
  <dl className="grid grid-cols-2 divide-x divide-white/12 rounded-[12px] bg-[rgb(6_9_16/0.38)] py-2.5">
    {[
      ['Carpet from', formatArea(area)],
      ['Price from', price === null ? 'Sold out' : formatINR(price)],
    ].map(([k, v]) => (
      <div key={k} className="px-3">
        <dt className="text-[12px] leading-4 text-(--s-mute)">{k}</dt>
        <dd className="mt-0.5 text-[16px] leading-5 font-medium whitespace-nowrap tabular-nums">{v}</dd>
      </div>
    ))}
  </dl>
);

const Arrow = () => (
  <svg viewBox="0 0 18 18" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3.5 9h11M10 4.5 14.5 9 10 13.5" />
  </svg>
);

/**
 * The page's words, on one tall sheet beside the picture. What matters stands on its own raised
 * card in the middle: the floor you point at (or the tower as a whole), beside the tower in small.
 */
export function TowerSheet({ project, tower, view, onOpen, away }: { project: Project; tower: Tower; view: number; onOpen: (n: number) => void; /** Slid out of the way while the camera flies. */ away: boolean }) {
  const floor = useShownFloor(tower.id);
  const setHovered = useViewer((st) => st.setHoveredFloor);
  const s = floor !== null ? floorSummary(project, tower.id, floor) : null;
  const offer = useOffer(project, tower);
  const query = `tower=${tower.id}&view=${view}`;
  const slide = `transition-[transform,opacity] duration-500 ease-(--ease-out-soft) ${away ? 'pointer-events-none opacity-0' : ''}`;
  const from = s?.units.filter((u) => u.status === 'available').map((u) => u.price) ?? [];

  return (
    <>
      <aside className={`sheet scroll-sheet absolute inset-y-4 left-4 z-20 hidden w-[calc(var(--sheet)-32px)] flex-col overflow-y-auto rounded-[22px] p-3 pt-6 lg:flex xl:p-4 xl:pt-7 short:pt-5 ${slide} ${away ? '-translate-x-12' : ''}`}>
        <div className="shrink-0 px-3">
          <a href="/" className="flex items-baseline justify-between gap-3">
            <span className="font-display text-[19px] leading-6">{project.branding.wordmark}</span>
            <span className="text-[13px] leading-5 text-(--s-ink2)">
              {project.name}, {project.city}
            </span>
          </a>
          <h1 className="mt-8 font-display text-[30px] leading-[1.16] tracking-[-0.01em] text-balance xl:text-[34px] short:mt-5 short:text-[25px]">Choose a floor, walk through the home</h1>
        </div>

        {/* The floor in hand. */}
        <section className="sheet-card mt-6 flex min-h-[372px] flex-1 flex-col rounded-[18px] p-4 short:mt-4 short:max-h-[460px]" style={{ maxHeight: 560 }}>
          <div className="flex min-h-0 flex-1 gap-4">
            <div className="flex w-[46px] shrink-0 flex-col items-center pt-1">
              <span className="mb-0.5 h-1.5 w-5 rounded-t-[2px] bg-white/20" />
              <div className="min-h-0 w-full flex-1">
                <Windows offer={offer} floor={floor} onPick={setHovered} onOpen={onOpen} />
              </div>
              <span className="mt-1 h-px w-[58px] bg-white/30" />
            </div>
            <div className="relative min-w-0 flex-1">
              <AnimatePresence initial={false}>
                {s ? (
                  <motion.div key="floor" {...fade} className="absolute inset-0 flex flex-col justify-between gap-3">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <span className="block text-[14px] leading-4 text-(--s-ink2)">Floor</span>
                        <Roll value={s.floorNumber} className={BIG} />
                      </div>
                      <span className={`pb-3 text-right text-[14px] leading-5 font-medium ${s.available ? 'text-(--s-open)' : 'text-(--s-ink2)'}`}>{openText(s)}</span>
                    </div>
                    <Pair area={Math.min(...s.units.map((u) => u.type.carpetArea))} price={from.length ? Math.min(...from) : null} />
                    <div>
                      <Homes s={s} query={query} />
                    </div>
                  </motion.div>
                ) : (
                  <motion.div key="tower" {...fade} className="absolute inset-0 flex flex-col justify-between gap-3">
                    <div>
                      <span className="block text-[14px] leading-4 text-(--s-ink2)">{tower.name}</span>
                      <div className="flex items-end gap-2.5">
                        <span className={BIG}>{offer.open}</span>
                        <span className="pb-2.5 text-[14px] leading-5 text-(--s-ink2)">
                          homes open
                          <span className="block">of {offer.total}</span>
                        </span>
                      </div>
                    </div>
                    <Pair area={Math.min(...offer.types.map((t) => t.type.carpetArea))} price={offer.from} />
                    <ul className="space-y-4">
                      {offer.types.map((t) => (
                        <li key={t.type.id}>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-[16px] leading-6 font-medium">{t.type.name}</span>
                            <span className="text-[15px] tabular-nums">{t.from !== null ? `from ${formatINR(t.from)}` : 'Sold out'}</span>
                          </div>
                          <div className="mt-1 flex justify-between gap-3 text-[13px] leading-5 text-(--s-ink2) tabular-nums">
                            <span>{formatArea(t.type.carpetArea)}</span>
                            <span>
                              {t.open} of {t.total} open
                            </span>
                          </div>
                          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/12">
                            <motion.span className="block h-full origin-left rounded-full bg-(--color-status-available)" initial={{ scaleX: 0 }} animate={{ scaleX: t.open / t.total }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          <button type="button" onClick={() => (s ? onOpen(s.floorNumber) : setHovered(offer.best))} className={`${ACT} mt-4 h-12 w-full gap-2 short:h-11`}>
            {s ? 'See the floor plan' : 'Show me an open floor'}
            <Arrow />
          </button>
        </section>
        <div className="mt-3 flex shrink-0 justify-center gap-5 text-[13px] leading-5 text-(--s-ink2)">
          {(['available', 'hold', 'sold'] as const).map((k) => (
            <span key={k} className="flex items-center gap-2">
              <span className="h-2 w-2.5 rounded-[2px]" style={{ background: COLOUR[k] }} />
              {k === 'available' ? 'Open' : TAKEN[k]}
            </span>
          ))}
        </div>

        <div className="mt-auto shrink-0 pt-4">
          <TimeToggle className="bg-(--s-raise)" />
          <div className="mt-3 px-3 text-(--s-mute)">
            <LegalLine className="gap-y-0.5" />
            <p className="mt-1 text-[12px] leading-4">Sample availability and prices</p>
          </div>
        </div>
      </aside>

      {/* Phones and small tablets: the same, as a sheet along the bottom. */}
      <div className={`sheet absolute inset-x-0 bottom-0 z-30 rounded-t-[20px] border-x-0 border-b-0 px-5 pt-5 lg:hidden ${slide} ${away ? 'translate-y-12' : ''}`} style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        {s ? (
          <>
            <div className="flex items-center gap-3 pb-3">
              <Roll value={s.floorNumber} className="font-display text-[44px] leading-none text-(--s-accent) tabular-nums" />
              <span className="leading-5">
                <span className="block text-[14px] text-(--s-ink2)">Floor</span>
                <span className={`block text-[14px] ${s.available ? 'text-(--s-open)' : 'text-(--s-mute)'}`}>{openText(s)}</span>
              </span>
              <button type="button" onClick={() => onOpen(s.floorNumber)} className={`${ACT} ml-auto h-11`}>
                See the plan
              </button>
            </div>
            <Homes s={s} query={query} compact />
          </>
        ) : (
          <>
            <h1 className="font-display text-[22px] leading-7 text-balance">Choose a floor, walk through the home</h1>
            <p className="mt-1 text-[14px] leading-5 text-(--s-ink2)">
              Tap a floor. {offer.open} homes open{offer.from !== null && <>, from <span className="whitespace-nowrap">{formatINR(offer.from)}</span></>}
            </p>
          </>
        )}
        {!s && <TimeToggle className="mt-4 bg-(--s-raise)" />}
        <LegalLine className="mt-3 text-(--s-mute)" />
      </div>
    </>
  );
}
