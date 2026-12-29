import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Project } from '@re/shared';
import { AmenitySign } from './signs';
import { Body, EASE, Small, Window } from './shell';

const picture = (group: string) => `/assets/amenities/${group.toLowerCase()}.webp`;
/** Each picture is shown this long before the next, until someone picks one: seconds. */
const TURN_S = 6;

/** What there is to enjoy: four large pictures to swipe through, and what each place offers. */
export function Amenities({ project, onClose }: { project: Project; onClose: () => void }) {
  const groups = project.amenities ?? [];
  const [[at, way], setAt] = useState<[number, number]>([0, 1]);
  const [free, setFree] = useState(() => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const n = groups.length;
  const step = (d: number) => {
    setFree(false);
    setAt(([i]) => [(i + d + n) % n, d]);
  };
  useEffect(() => {
    if (!free || n < 2) return;
    const id = setTimeout(() => setAt(([i]) => [(i + 1) % n, 1]), TURN_S * 1000);
    return () => clearTimeout(id);
  }, [free, at, n]);
  const g = groups[at];
  if (!g) return <Window title="Amenities" onClose={onClose} className="h-32">{null}</Window>;

  return (
    <>
      <Window title="Amenities" onClose={onClose} className="h-[55%] min-h-[310px] bg-[#131b2c]">
        <AnimatePresence initial={false} custom={way}>
          <motion.div
            key={g.group}
            custom={way}
            variants={{ in: (d: number) => ({ x: `${d * 100}%` }), on: { x: 0 }, out: (d: number) => ({ x: `${d * -32}%`, opacity: 0.35 }) }}
            initial="in"
            animate="on"
            exit="out"
            transition={{ duration: 0.65, ease: EASE }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.5}
            onDragStart={() => setFree(false)}
            onDragEnd={(_, i) => {
              if (Math.abs(i.offset.x) > 70 || Math.abs(i.velocity.x) > 500) step(i.offset.x < 0 ? 1 : -1);
            }}
            className="absolute inset-0 cursor-grab touch-pan-y overflow-hidden active:cursor-grabbing"
          >
            <motion.img src={picture(g.group)} alt="" draggable={false} className="size-full object-cover" initial={{ scale: 1 }} animate={{ scale: free ? 1.08 : 1 }} transition={{ duration: TURN_S + 1, ease: 'linear' }} />
          </motion.div>
        </AnimatePresence>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-linear-to-t from-[#0b0f19]/85 to-transparent" />
        <div className="pointer-events-none absolute inset-x-5 bottom-4 flex items-end justify-between sm:inset-x-7">
          <motion.h3 key={g.group} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: 0.15, ease: EASE }} className="font-display text-[34px] leading-10">
            {g.group}
          </motion.h3>
          <div className="pointer-events-auto flex gap-1.5">
            {([-1, 1] as const).map((d) => (
              <button key={d} type="button" onClick={() => step(d)} aria-label={d < 0 ? 'Previous' : 'Next'} className="grid size-10 place-items-center rounded-full bg-[#0f1420]/70 transition-colors duration-150 hover:bg-(--s-act) hover:text-[#10141d]">
                <svg viewBox="0 0 18 18" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d={d < 0 ? 'M11 4.5 6.5 9l4.5 4.5' : 'M7 4.5 11.5 9 7 13.500'} />
                </svg>
              </button>
            ))}
          </div>
        </div>
      </Window>
      <Body>
        <div className="grid grid-cols-4 gap-2.5">
          {groups.map((x, i) => (
            <button
              key={x.group}
              type="button"
              aria-pressed={i === at}
              onClick={() => {
                setFree(false);
                setAt([i, i >= at ? 1 : -1]);
              }}
              className="group/thumb text-left"
            >
              <span className={`relative block aspect-[4/3] overflow-hidden rounded-[10px] outline-2 outline-offset-2 transition-[outline-color,opacity] duration-200 ${i === at ? 'outline-(--s-act)' : 'opacity-65 outline-transparent group-hover/thumb:opacity-100'}`}>
                <img src={picture(x.group)} alt="" draggable={false} className="size-full object-cover" />
              </span>
              <span className={`mt-2.5 block text-[13px] leading-4 ${i === at ? 'font-medium text-(--s-ink)' : 'text-(--s-ink2)'}`}>{x.group}</span>
            </button>
          ))}
        </div>
        <ul key={g.group} className="mt-6 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          {g.items.map((item, i) => (
            <motion.li
              key={item}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 + i * 0.05, ease: EASE }}
              className="flex min-h-[60px] items-center gap-3 rounded-[12px] bg-(--s-raise) px-3.5 py-2 text-[14px] leading-[18px]"
            >
              <AmenitySign name={item} className="size-6 shrink-0 text-(--s-accent)" />
              {item}
            </motion.li>
          ))}
        </ul>
        <Small>Artist&rsquo;s impressions. Sample amenities, for the demo.</Small>
      </Body>
    </>
  );
}
