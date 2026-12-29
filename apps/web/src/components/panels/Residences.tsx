import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { bounds, formatArea, formatINR, roomSize, type Project, type Pt } from '@re/shared';
import { roomSlugs, spacesOf } from '../../features/unit/walk';
import { ACT, QUIET } from '../controls';
import { Body, EASE, Small, Tabs, Window } from './shell';

/** A picture of each room, taken in the walk-through (tools/render/README: publish). */
const picture = (typeId: string, slug: string) => `/assets/rooms/${typeId.replace(/^ut-/, '')}/${slug}.webp`;

/** A room's name as it is said: "the living room". */
const spoken = (name: string) => name.toLowerCase().replace(/^living$/, 'living room').replace(/^dining$/, 'dining area').replace(/^utility$/, 'utility room');

/** The homes: a picture of the room you point at on the plan, the figures, and the way in. */
export function Residences({ project, onClose }: { project: Project; onClose: () => void }) {
  const navigate = useNavigate();
  const types = useMemo(
    () =>
      project.unitTypes
        .filter((t) => t.layout)
        .map((type) => {
          const all = project.units.filter((u) => u.unitTypeId === type.id);
          const open = all.filter((u) => u.status === 'available').sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
          const slugs = roomSlugs(type.layout!);
          const start = Math.max(0, slugs.indexOf('living'));
          return { type, layout: type.layout!, slugs, start, total: all.length, open };
        })
        .sort((a, b) => b.type.carpetArea - a.type.carpetArea),
    [project],
  );
  const [typeId, setTypeId] = useState(types[0].type.id);
  const t = types.find((x) => x.type.id === typeId)!;
  const [room, setRoom] = useState(t.start);
  const spaces = spacesOf(t.layout);
  const at = spaces[room];

  const go = (path: string) => {
    const home = t.open[0];
    if (!home) return;
    const view = project.views?.findIndex((v) => v.towerId === home.towerId) ?? -1;
    navigate(`/unit/${home.id}${path}?tower=${home.towerId}${view >= 0 ? `&view=${view}` : ''}`);
  };
  const b = bounds([...t.layout.rooms, ...t.layout.outdoor].flatMap((r) => r.outline));
  const path = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;

  return (
    <>
      <Window title="Residences" onClose={onClose} className="h-[42%] min-h-[280px] bg-[#131b2c]">
        <AnimatePresence initial={false}>
          <motion.img
            key={`${typeId}-${room}`}
            src={picture(typeId, t.slugs[room])}
            alt={`${at.name} of the ${t.type.name}`}
            draggable={false}
            className="absolute inset-0 size-full object-cover"
            initial={{ opacity: 0, scale: 1.08 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ opacity: { duration: 0.35 }, scale: { duration: 1.4, ease: EASE } }}
          />
        </AnimatePresence>
        <div className="absolute inset-x-0 bottom-0 h-32 bg-linear-to-t from-[#0b0f19]/85 to-transparent" />
        <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-4 sm:inset-x-7">
          <motion.div key={`${typeId}-${room}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }}>
            <p className="font-display text-[24px] leading-7">{at.name}</p>
            <p className="text-[14px] leading-5 text-(--s-ink2) tabular-nums">{roomSize(at)}</p>
          </motion.div>
          <Tabs
            id="residence"
            options={types.map((x) => ({ value: x.type.id, label: x.type.name }))}
            value={typeId}
            onPick={(id) => {
              setTypeId(id);
              setRoom(types.find((x) => x.type.id === id)!.start);
            }}
          />
        </div>
      </Window>
      <Body>
        <div className="grid grid-cols-[1.12fr_1fr] gap-5 sm:gap-7">
          <div>
            <svg viewBox={`${b.x - 0.6} ${b.y - 0.6} ${b.w + 1.2} ${b.h + 1.2}`} className="block h-[210px] w-full" role="group" aria-label="Plan of the home">
              {t.layout.outdoor.map((r) => (
                <path key={r.name} d={path(r.outline)} fill="none" stroke="rgb(255 255 255 / .35)" strokeWidth={0.22} strokeDasharray="0.8 0.7" />
              ))}
              {spaces.map((r, i) => (
                <path
                  key={i}
                  d={path(r.outline)}
                  fill={i === room ? 'var(--s-act)' : 'rgb(255 255 255 / .07)'}
                  stroke="rgb(255 255 255 / .55)"
                  strokeWidth={0.26}
                  strokeLinejoin="round"
                  className={`cursor-pointer transition-[fill] duration-150 ${i === room ? '' : 'hover:fill-white/25'}`}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setRoom(i)}
                  onClick={() => setRoom(i)}
                >
                  <title>{r.name}</title>
                </path>
              ))}
            </svg>
            <p className="mt-3 text-[13px] leading-5 text-(--s-mute)">Tap a room to look inside</p>
          </div>
          <motion.div key={typeId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
            <p className="text-[13px] leading-4 text-(--s-ink2)">Price from</p>
            <p className="mt-1 font-display text-[34px] leading-9 whitespace-nowrap text-(--s-accent) tabular-nums">{t.open[0] ? formatINR(t.open[0].price) : 'Sold out'}</p>
            <dl className="mt-4 border-t border-(--s-line) text-[14px]">
              {[
                ['Carpet area', formatArea(t.type.carpetArea)],
                ['Bedrooms', t.type.beds],
                ['Bathrooms', t.type.baths],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-(--s-line) py-2">
                  <dt className="text-(--s-ink2)">{k}</dt>
                  <dd className="font-medium whitespace-nowrap tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 flex justify-between text-[13px] leading-5 text-(--s-ink2) tabular-nums">
              <span>{t.open.length} open</span>
              <span>of {t.total}</span>
            </p>
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/12">
              <motion.span className="block h-full origin-left rounded-full bg-(--color-status-available)" initial={{ scaleX: 0 }} animate={{ scaleX: t.open.length / Math.max(1, t.total) }} transition={{ duration: 0.8, ease: EASE }} />
            </span>
          </motion.div>
        </div>
        <button type="button" disabled={!t.open[0]} onClick={() => go(`/walk/${t.slugs[room]}`)} className={`${ACT} mt-6 h-12 w-full disabled:opacity-50`}>
          Walk into the {spoken(at.name)}
        </button>
        <button type="button" disabled={!t.open[0]} onClick={() => go('')} className={`${QUIET} mt-2 h-11 w-full border border-(--s-line) disabled:opacity-50`}>
          See the whole home in 3D
        </button>
        <Small>Computer-generated pictures; furniture is for illustration only. Prices and availability are sample data.</Small>
      </Body>
    </>
  );
}
