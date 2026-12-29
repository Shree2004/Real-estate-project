import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { Project } from '@re/shared';
import { useVisit } from '../store/visit';
import { ACT } from './controls';
import { Amenities } from './panels/Amenities';
import { Location } from './panels/Location';
import { Residences } from './panels/Residences';
import { EASE } from './panels/shell';

type Panel = 'residences' | 'location' | 'amenities' | 'menu';
const LINKS: { label: string; panel: Exclude<Panel, 'menu'> }[] = [
  { label: 'Residences', panel: 'residences' },
  { label: 'Location', panel: 'location' },
  { label: 'Amenities', panel: 'amenities' },
];

/** The links over the picture, each opening a sheet from the right, and the way to book a visit. */
export function NavBar({ project }: { project: Project }) {
  const [open, setOpen] = useState<Panel | null>(null);
  const showVisit = useVisit((s) => s.show);
  const close = () => setOpen(null);
  const visit = () => {
    close();
    showVisit();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  // On a phone the panel hides the whole page: once it is there, the tower behind it stops drawing.
  const shown = open !== null;
  useEffect(() => {
    if (!shown || !window.matchMedia('(max-width: 639px)').matches) return;
    const { classList } = document.documentElement;
    const id = setTimeout(() => classList.add('covered'), 700);
    return () => {
      clearTimeout(id);
      classList.remove('covered');
    };
  }, [shown]);

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-20 items-center justify-between gap-4 px-5 lg:top-4 lg:h-auto lg:justify-end lg:px-4">
        <a href="/" className="pointer-events-auto text-white lg:hidden">
          <span className="block font-display text-[18px] leading-6">{project.branding.wordmark}</span>
          <span className="block text-[13px] leading-4 text-white/85">
            {project.name}, {project.city}
          </span>
        </a>

        <nav className={`sheet pointer-events-auto hidden items-center gap-1 rounded-[16px] p-2 transition-opacity duration-200 lg:flex ${open ? 'opacity-0' : ''}`}>
          {LINKS.map((l) => (
            <button
              key={l.panel}
              type="button"
              onClick={() => setOpen(l.panel === open ? null : l.panel)}
              aria-expanded={l.panel === open}
              className="h-10 rounded-[10px] px-4 text-[15px] font-medium transition-colors duration-150 hover:bg-(--s-raise)"
            >
              {l.label}
            </button>
          ))}
          <button type="button" onClick={visit} className="ml-1 h-10 rounded-[10px] bg-(--s-act) px-5 text-[15px] font-medium text-(--s-bg) transition-[background-color,transform] duration-150 hover:bg-(--s-accent) active:scale-[0.98]">
            Book a visit
          </button>
        </nav>

        <button type="button" onClick={() => setOpen('menu')} aria-expanded={open === 'menu'} className="sheet pointer-events-auto h-10 rounded-[10px] px-4 text-[15px] font-medium lg:hidden">
          Menu
        </button>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div key="shade" className="pointer-events-auto absolute inset-0 z-40" onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <div className="absolute inset-0 bg-ink-950/45" />
          </motion.div>
        )}
        {open && (
          <motion.aside
            key="sheet"
            role="dialog"
            aria-label={open === 'menu' ? 'Menu' : LINKS.find((l) => l.panel === open)?.label}
            className={`sheet pointer-events-auto absolute inset-0 z-50 scroll-sheet flex flex-col overflow-y-auto sm:inset-y-4 sm:right-4 sm:left-auto sm:rounded-[22px] ${open === 'location' ? 'sm:w-[560px]' : 'sm:w-[500px]'}`}
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.32, ease: EASE }}
          >
            {open === 'menu' && (
              <div className="flex flex-1 flex-col px-6 pt-5 pb-8">
                <div className="mb-6 flex items-center justify-between">
                  <h2 className="font-display text-[28px] leading-9">Menu</h2>
                  <button type="button" onClick={close} className="-mr-3 h-10 rounded-[10px] px-3 text-[15px] text-(--s-ink2)">
                    Close
                  </button>
                </div>
                <ul className="border-t border-(--s-line)">
                  {LINKS.map((l) => (
                    <li key={l.panel}>
                      <button type="button" onClick={() => setOpen(l.panel)} className="h-16 w-full border-b border-(--s-line) text-left font-display text-[24px]">
                        {l.label}
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={visit} className={`${ACT} mt-8 h-12 w-full`}>
                  Book a visit
                </button>
              </div>
            )}
            {open === 'residences' && <Residences project={project} onClose={close} />}
            {open === 'location' && <Location project={project} onClose={close} />}
            {open === 'amenities' && <Amenities project={project} onClose={close} />}
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
