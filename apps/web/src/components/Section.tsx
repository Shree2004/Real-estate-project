import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';

const EASE = [0.22, 1, 0.36, 1] as const;

/** A panel section: an icon and a title, folding open and shut. */
export function Section({ icon, title, aside, children, className = '' }: { icon: ReactNode; title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`overflow-hidden rounded-2xl border border-white/[0.13] bg-white/[0.065] shadow-[inset_0_1px_0_rgba(255,255,255,.09),0_14px_34px_-22px_rgba(0,0,0,.9)] backdrop-blur-xl ${className}`}>
      <header className="flex items-center gap-2.5 px-3.5 py-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/[0.08] text-brass-300">{icon}</span>
        <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-white">{title}</h3>
        {aside}
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={open ? `Fold ${title}` : `Open ${title}`}
          className="grid size-6 shrink-0 place-items-center rounded-md border border-white/25 text-white/85 transition-colors hover:border-brass-300/70 hover:text-brass-300"
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M2 5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            {!open && <path d="M5 2v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
          </svg>
        </button>
      </header>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
            <div className="border-t border-white/10 px-3.5 pt-3 pb-3.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

