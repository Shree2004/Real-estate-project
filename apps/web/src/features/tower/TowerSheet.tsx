import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Elevator } from '@lucasmarkes/hairline/react';
import { floorSummary, formatArea, formatINR, type FloorSummary, type Project, type Tower, type UnitStatus } from '@re/shared';
import { useViewer } from '../../store/viewer';
import { ACT } from '../../components/controls';
import { TimeToggle } from './TimeToggle';
import { LegalLine } from '../../components/Legal';

const swap = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.16 } };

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

/** What a tower has to offer, by home type: which floors, how many are open, and from what price. */
function useOffer(project: Project, tower: Tower) {
  return useMemo(() => {
    const mine = project.units.filter((u) => u.towerId === tower.id);
    const open = mine.filter((u) => u.status === 'available');
    const types = project.unitTypes
      .map((type) => {
        const all = mine.filter((u) => u.unitTypeId === type.id);
        const free = all.filter((u) => u.status === 'available');
        const floors = all.map((u) => u.floorNumber);
        return { type, floors: [Math.min(...floors), Math.max(...floors)], open: free.length, from: free.length ? Math.min(...free.map((u) => u.price)) : null, any: all.length > 0 };
      })
      .filter((t) => t.any)
      .sort((a, b) => b.floors[1] - a.floors[1]);
    return { total: mine.length, open: open.length, from: open.length ? Math.min(...open.map((u) => u.price)) : null, types };
  }, [project, tower.id]);
}

export const openText = (s: FloorSummary) =>
  s.available ? `${s.available} of ${s.total} open` : s.units.some((u) => u.status === 'hold') ? 'None open, some on hold' : 'Sold out';

const TAKEN: Record<Exclude<UnitStatus, 'available'>, string> = { hold: 'On hold', sold: 'Sold' };

/** The homes on a floor: each a line, the open ones leading straight into the home. */
function Homes({ s, query, compact = false }: { s: FloorSummary; query: string; compact?: boolean }) {
  return (
    <ul className="border-t border-(--s-line)">
      {s.units.map((u) => {
        const open = u.status === 'available';
        const line = (
          <>
            <span className={`w-14 text-[15px] tabular-nums ${open ? 'font-medium' : 'text-(--s-mute)'}`}>{u.id}</span>
            <span className="min-w-0 flex-1 text-[14px] text-(--s-ink2)">
              {u.type.name}
              <span className="text-(--s-mute)"> · {formatArea(u.type.carpetArea)}</span>
            </span>
            <span className={`text-[15px] tabular-nums ${open ? 'font-medium' : 'text-(--s-mute)'}`}>{u.status === 'available' ? formatINR(u.price) : TAKEN[u.status]}</span>
          </>
        );
        const row = `flex items-center gap-3 border-b border-(--s-line) ${compact ? 'h-10' : 'h-12 short:h-10'}`;
        return (
          <li key={u.id}>
            {open ? (
              <Link to={`/unit/${u.id}?${query}`} className={`${row} transition-colors duration-150 hover:text-(--s-accent)`} aria-label={`Home ${u.id}, ${u.type.name}, ${formatINR(u.price)}`}>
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
 * The page's words, on one tall sheet beside the picture: the project, then the tower in brief or
 * the last floor you pointed at, and the hour. In a low window it closes up: smaller words, no drawing.
 */
export function TowerSheet({ project, tower, view, onOpen, away }: { project: Project; tower: Tower; view: number; onOpen: (n: number) => void; /** Slid out of the way while the camera flies. */ away: boolean }) {
  const floor = useShownFloor(tower.id);
  const s = floor !== null ? floorSummary(project, tower.id, floor) : null;
  const offer = useOffer(project, tower);
  const query = `tower=${tower.id}&view=${view}`;
  const slide = `transition-[transform,opacity] duration-500 ease-(--ease-out-soft) ${away ? 'pointer-events-none opacity-0' : ''}`;

  return (
    <>
      <aside className={`sheet scroll-sheet absolute inset-y-4 left-4 z-20 hidden w-[calc(var(--sheet)-32px)] flex-col overflow-y-auto rounded-[20px] px-6 pt-7 pb-5 lg:flex xl:px-8 short:px-6 short:pt-5 short:pb-4 ${slide} ${away ? '-translate-x-12' : ''}`}>
        <a href="/" className="block shrink-0">
          <span className="block font-display text-[20px] leading-6">{project.branding.wordmark}</span>
          <span className="mt-1 block text-[14px] leading-5 text-(--s-ink2)">
            {project.name}, {project.city}
          </span>
        </a>

        <h1 className="mt-10 shrink-0 font-display text-[34px] leading-[1.18] tracking-[-0.01em] text-balance xl:max-w-[320px] xl:text-[42px] short:mt-5 short:max-w-none short:text-[27px]">Choose a floor, walk through the home</h1>
        <p className="mt-5 shrink-0 text-[16px] leading-6 text-(--s-ink2) short:mt-2 short:text-[15px]">
          {offer.open} homes open in {tower.name}
          {offer.from !== null && <>, from <span className="whitespace-nowrap">{formatINR(offer.from)}</span></>}
        </p>

        <div className="relative mt-8 min-h-[290px] flex-1 short:mt-4 short:min-h-[232px]">
          <AnimatePresence initial={false}>
            {s ? (
              <motion.div key="floor" {...swap} className="absolute inset-0 flex flex-col">
                <div className="flex items-baseline justify-between pb-4 short:pb-2">
                  <span className="flex items-baseline gap-2">
                    <span className="text-[16px] text-(--s-ink2) short:text-[15px]">Floor</span>
                    <span className="font-display text-[48px] leading-none tabular-nums short:text-[32px]">{s.floorNumber}</span>
                  </span>
                  <span className={`text-[14px] ${s.available ? 'text-(--s-open)' : 'text-(--s-ink2)'}`}>{openText(s)}</span>
                </div>
                <Homes s={s} query={query} />
                <button type="button" onClick={() => onOpen(s.floorNumber)} className={`${ACT} mt-6 h-12 w-full short:mt-4 short:h-11`}>
                  See the floor plan
                </button>
              </motion.div>
            ) : (
              <motion.div key="idle" {...swap} className="absolute inset-0 flex flex-col">
                <ul className="border-t border-(--s-line)">
                  {offer.types.map((t) => (
                    <li key={t.type.id} className="flex items-baseline gap-3 border-b border-(--s-line) py-3.5 short:py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] leading-6 font-medium">{t.type.name}</span>
                        <span className="block text-[14px] leading-6 text-(--s-ink2) short:leading-5">
                          {formatArea(t.type.carpetArea)}, floors {t.floors[0]} to {t.floors[1]}
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block text-[16px] leading-6">{t.from !== null ? `from ${formatINR(t.from)}` : 'Sold out'}</span>
                        <span className="block text-[14px] leading-6 text-(--s-ink2) short:leading-5">{t.open} open</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-[15px] leading-6 text-(--s-ink2) short:mt-4">Point to a floor on the tower to see its homes</p>
                <div className="@container-size mt-4 flex min-h-0 flex-1 items-end short:hidden">
                  <Elevator className="sheet-figure w-[min(260px,125cqh)]" label="A lift travelling between four floors" intensity={0.5} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <TimeToggle className="mt-6 shrink-0 bg-(--s-raise) short:mt-3" />
        <div className="mt-5 shrink-0 text-(--s-mute) short:mt-3">
          <p className="text-[12px] leading-4">Sample availability and prices</p>
          <LegalLine className="mt-1 gap-y-0.5" />
        </div>
      </aside>

      {/* Phones and small tablets: the same, as a sheet along the bottom. */}
      <div className={`sheet absolute inset-x-0 bottom-0 z-30 rounded-t-[20px] border-x-0 border-b-0 px-5 pt-5 lg:hidden ${slide} ${away ? 'translate-y-12' : ''}`} style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        {s ? (
          <>
            <div className="flex items-center gap-3 pb-3">
              <span className="font-display text-[32px] leading-none tabular-nums">{s.floorNumber}</span>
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
