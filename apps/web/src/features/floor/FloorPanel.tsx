import { motion } from 'motion/react';
import { formatArea, formatINR, type FloorSummary, type Tower, type UnitStatus } from '@re/shared';
import { ACT, QUIET } from '../../components/controls';
import { IconButton, Segment } from '../../components/PageBar';
import { useVisit } from '../../store/visit';
import { FILL } from './FloorPlan';

export type Home = FloorSummary['units'][number] & {
  side: string;
  facing: string;
  /** For a sold home: nearest floor where the same home is still available. */
  freeOn: number | null;
};

export const STATUS_LABEL: Record<UnitStatus, string> = { available: 'Open', hold: 'On hold', sold: 'Sold' };
export const STATUS_INK: Record<UnitStatus, string> = { available: 'text-(--s-open)', hold: 'text-[#f2c183]', sold: 'text-(--s-mute)' };
const STATUSES: UnitStatus[] = ['available', 'hold', 'sold'];
const EASE = [0.22, 1, 0.36, 1] as const;

/** Up and down the tower. */
export function FloorPager({ n, total, onFloor }: { n: number; total: number; onFloor: (m: number) => void }) {
  return (
    <div className="flex shrink-0">
      <IconButton sign="down" label="Floor below" disabled={n <= 1} onClick={() => onFloor(n - 1)} />
      <IconButton sign="up" label="Floor above" disabled={n >= total} onClick={() => onFloor(n + 1)} />
    </div>
  );
}

export function TowerSwitch({ towers, tower, onPick, short }: { towers: Tower[]; tower: Tower; onPick: (t: Tower) => void; /** Just the letters. */ short?: boolean }) {
  return (
    <Segment
      id="tower"
      options={towers.map((t) => ({ value: t.id, label: short ? t.name.replace('Tower ', '') : t.name, name: t.name }))}
      value={tower.id}
      onPick={(id) => onPick(towers.find((t) => t.id === id)!)}
    />
  );
}

/** What a home costs, or why it can't be had. */
const worth = (h: Home) => (h.status === 'sold' ? STATUS_LABEL.sold : formatINR(h.price));
const elsewhere = (h: Home) => (h.status === 'hold' ? STATUS_LABEL.hold : h.status === 'sold' && h.freeOn !== null ? `Open on floor ${h.freeOn}` : '');

/** One of the plan's switches: a swatch of the plan's own colour, what it shows, and how many. */
function Switch({ on, swatch, label, count, onClick }: { on: boolean; swatch?: string; label: string; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-9 items-center gap-2 rounded-[9px] border px-2.5 text-[14px] whitespace-nowrap transition-colors duration-150 ${
        on ? 'border-transparent bg-(--s-raise) text-(--s-ink) hover:bg-(--s-pick)' : 'border-(--s-line) text-(--s-mute) hover:text-(--s-ink)'
      }`}
    >
      {swatch && <span className="size-3 rounded-[3px] border transition-[background-color] duration-150" style={{ borderColor: swatch, background: on ? swatch : 'transparent' }} />}
      {label}
      <span className="text-(--s-ink2) tabular-nums">{count}</span>
    </button>
  );
}

/** The homes on this floor, each lit on the plan as you point to it, and what the plan shows. */
export function HomesPanel({
  homes,
  active,
  dimmed,
  types,
  shown,
  onHover,
  onOpen,
  onTypes,
  onToggleStatus,
}: {
  homes: Home[];
  active: string | null;
  /** Slot codes switched off below. */
  dimmed: Set<string>;
  /** Home types on this floor, and whether each is picked (none picked: all shown). */
  types: { id: string; name: string; on: boolean }[];
  shown: Set<UnitStatus>;
  onHover: (code: string | null) => void;
  onOpen: (h: Home) => void;
  /** The home types to show only (empty: all). */
  onTypes: (ids: string[]) => void;
  onToggleStatus: (s: UnitStatus) => void;
}) {
  const none = !types.some((t) => t.on);
  const visible = (id: string) => none || !!types.find((t) => t.id === id)?.on;
  const toggleType = (id: string) => {
    const next = types.filter((t) => (t.id === id ? !visible(t.id) : visible(t.id))).map((t) => t.id);
    onTypes(next.length === types.length ? [] : next);
  };
  return (
    <>
      <ul onPointerLeave={() => onHover(null)}>
        {homes.map((h) => (
          <li key={h.id} className="border-b border-(--s-line)">
            <button
              type="button"
              onPointerEnter={() => onHover(h.slotCode)}
              onFocus={() => onHover(h.slotCode)}
              onClick={() => onOpen(h)}
              className={`flex w-full items-center gap-3 px-4 py-3.5 text-left lg:gap-4 lg:px-5 transition-[background-color,opacity] duration-150 ${active === h.slotCode ? 'bg-(--s-raise)' : ''} ${dimmed.has(h.slotCode) ? 'opacity-45' : ''}`}
            >
              <span className={`shrink-0 font-display text-[22px] leading-6 lg:min-w-[52px] tabular-nums ${h.status === 'sold' ? 'text-(--s-ink2)' : ''}`}>{h.id}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] leading-5">{h.type.name}</span>
                <span className="block truncate text-[13px] leading-5 text-(--s-ink2)">{formatArea(h.type.carpetArea)}</span>
              </span>
              <span className="text-right tabular-nums">
                <span className={`block text-[15px] leading-5 ${h.status === 'sold' ? 'text-(--s-ink2)' : 'font-medium'}`}>{worth(h)}</span>
                <span className={`block text-[13px] leading-5 ${h.status === 'hold' ? STATUS_INK.hold : 'text-(--s-ink2)'}`}>{elsewhere(h) || h.side}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="px-5 pt-4 pb-5">
        <p className="text-[13px] leading-4 text-(--s-ink2)">Shown on the plan</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {STATUSES.map((st) => (
            <Switch key={st} on={shown.has(st)} swatch={FILL[st]} label={STATUS_LABEL[st]} count={homes.filter((h) => h.status === st).length} onClick={() => onToggleStatus(st)} />
          ))}
        </div>
        {types.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {types.map((t) => (
              <Switch key={t.id} on={visible(t.id)} label={t.name} count={homes.filter((h) => h.unitTypeId === t.id).length} onClick={() => toggleType(t.id)} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- on the plan

/** A home's name on the plan, over its colour. */
export function Marker({
  h,
  on,
  dim,
  small,
  onHover,
  onPick,
}: {
  h: Home;
  on: boolean;
  dim: boolean;
  small: boolean;
  onHover: (c: string | null) => void;
  onPick: (h: Home) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Home ${h.id}, ${h.type.name}, ${STATUS_LABEL[h.status]}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(h.slotCode)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(null)}
      onClick={() => onPick(h)}
      className="absolute text-center whitespace-nowrap transition-opacity duration-300 [text-shadow:0_1px_8px_rgb(5_10_22/.6)]"
      style={{ transform: 'translate(-50%,-50%)', opacity: dim ? 0.4 : 1 }}
    >
      <span className={`block font-display tabular-nums transition-colors duration-200 ${small ? 'text-[17px] leading-5' : h.id.length > 4 ? 'text-[25px] leading-8' : 'text-[30px] leading-8'} ${on ? 'text-brass-300' : 'text-white'}`}>{small ? h.slotCode : h.id}</span>
      {!small && (
        <>
          <span className="mt-1 block text-[13px] leading-4 text-white/85">{h.type.name}</span>
          <span className="block text-[13px] leading-5 text-white/85 tabular-nums">{h.status === 'available' ? formatINR(h.price) : STATUS_LABEL[h.status]}</span>
        </>
      )}
    </button>
  );
}

/** Details of one home, and what you can do next. */
export function HomeCard({ home: h, onOpen }: { home: Home; onOpen: (h: Home) => void }) {
  return (
    <div className="sheet rounded-[16px] p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-[24px] leading-7 tabular-nums">Home {h.id}</p>
        <span className={`text-[14px] ${STATUS_INK[h.status]}`}>{STATUS_LABEL[h.status]}</span>
      </div>
      <p className="mt-2 text-[15px] leading-6">
        {h.type.name}, {formatArea(h.type.carpetArea)}
      </p>
      <p className="text-[14px] leading-5 text-(--s-ink2)">
        {h.type.beds} beds, {h.type.baths} baths
        <br />
        {h.side}, facing {h.facing.toLowerCase()}
      </p>
      {h.status !== 'sold' && <p className="mt-3 text-[20px] leading-6 font-medium tabular-nums">{formatINR(h.price)}</p>}
      {h.status !== 'sold' ? (
        <button type="button" onClick={() => onOpen(h)} className={`${ACT} mt-4 w-full`}>
          See this home
        </button>
      ) : h.freeOn !== null ? (
        <button type="button" onClick={() => onOpen(h)} className={`${QUIET} mt-4 w-full bg-(--s-raise)`}>
          Same home on floor {h.freeOn}
        </button>
      ) : (
        <p className="mt-3 text-[14px] text-(--s-ink2)">Sold on every floor</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- phones

/** Phones: the homes in a bottom sheet; tap to pick one, then see it. */
export function MobileSheet({ homes, picked, onPick, onOpen, leaving }: { homes: Home[]; picked: Home | null; onPick: (h: Home) => void; onOpen: (h: Home) => void; leaving: boolean }) {
  return (
    <motion.div
      className="sheet absolute inset-x-3 z-30 rounded-[20px] pt-1"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      initial={{ opacity: 0, y: 40 }}
      animate={leaving ? { opacity: 0, y: 40 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: leaving ? 0 : 0.35, ease: EASE }}
    >
      <ul>
        {homes.map((h) => (
          <li key={h.id} className="border-b border-(--s-line)">
            <button type="button" onClick={() => onPick(h)} className={`flex h-[52px] w-full items-center gap-3 px-4 text-left transition-colors duration-150 ${picked?.id === h.id ? 'bg-(--s-raise)' : ''}`}>
              <span className="size-3 shrink-0 rounded-[3px]" style={{ background: FILL[h.status] }} />
              <span className="shrink-0 font-display text-[19px] leading-6 tabular-nums">{h.id}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-(--s-ink2)">
                {h.type.name}, {formatArea(h.type.carpetArea)}
              </span>
              <span className={`shrink-0 text-[15px] tabular-nums ${h.status === 'sold' ? 'text-(--s-ink2)' : ''}`}>{h.status === 'hold' ? STATUS_LABEL.hold : worth(h)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 p-3">
        {!picked ? (
          <p className="flex-1 px-1 text-[14px] text-(--s-ink2)">Tap a home on the plan</p>
        ) : picked.status === 'sold' && picked.freeOn === null ? (
          <p className="flex-1 px-1 text-[14px] text-(--s-ink2)">Sold on every floor</p>
        ) : (
          <button type="button" onClick={() => onOpen(picked)} className={`${ACT} h-11 flex-1`}>
            {picked.status === 'sold' ? `Go to floor ${picked.freeOn}` : `See home ${picked.id}`}
          </button>
        )}
        <button type="button" onClick={() => useVisit.getState().show(picked?.id ?? null)} className={`${QUIET} h-11 bg-(--s-raise)`}>
          Book a visit
        </button>
      </div>
    </motion.div>
  );
}
