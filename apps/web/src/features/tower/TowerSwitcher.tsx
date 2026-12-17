import { AnimatePresence, motion } from 'motion/react';
import type { Tower } from '@re/shared';

/**
 * Arrow to the next view round the estate: names the tower that will be in the
 * middle and turns the camera to it.
 */
export function TowerArrow({
  to,
  busy,
  onTurn,
  className = '',
}: {
  to: Tower | null;
  busy: boolean;
  onTurn: () => void;
  className?: string;
}) {
  return (
    <AnimatePresence>
      {to && (
        <motion.button
          key="next"
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 12 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          onClick={onTurn}
          disabled={busy}
          aria-label={`Go to ${to.name}`}
          className={`glass-strong group pointer-events-auto flex items-center gap-3 rounded-full p-1.5 text-left disabled:opacity-50 sm:py-2 sm:pr-2 sm:pl-4 ${className}`}
        >
          <span className="hidden flex-col justify-center sm:flex">
            <span className="text-[13.5px] leading-tight font-medium text-white">{to.name}</span>
            <span className="text-[11px] leading-tight text-white/55">{to.floors.length} floors</span>
          </span>
          <span
            className={`grid size-10 place-items-center rounded-full bg-brass-400 text-ink-950 transition-transform duration-300 group-hover:translate-x-0.5`}
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
