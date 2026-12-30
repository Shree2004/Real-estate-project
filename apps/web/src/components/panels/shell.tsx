import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Sign } from '../PageBar';

export const EASE = [0.22, 1, 0.36, 1] as const;

/** The upper half of a panel: a picture or a map from edge to edge, with the panel's name on it. */
export function Window({ title, onClose, className = '', children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) {
  return (
    <div className={`relative shrink-0 overflow-hidden ${className}`}>
      {children}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-linear-to-b from-[#0b0f19]/75 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-5 sm:px-7 sm:pt-6">
        <h2 className="font-display text-[30px] leading-9 text-(--s-ink)">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="pointer-events-auto -mt-0.5 -mr-1 grid size-10 place-items-center rounded-full bg-[#0f1420]/70 text-(--s-ink) transition-colors duration-150 hover:bg-[#0f1420]">
          <Sign name="close" />
        </button>
      </div>
    </div>
  );
}

/** What is under the window. `scrolls`: only this moves, the window stays (where the screen is tall enough for both). */
export const Body = ({ scrolls, children }: { scrolls?: boolean; children: ReactNode }) => (
  <div className={`flex flex-1 flex-col px-5 pt-5 pb-6 sm:px-7 ${scrolls ? 'scroll-sheet [@media(min-height:560px)]:min-h-0 [@media(min-height:560px)]:overflow-y-auto [@media(min-height:560px)]:overscroll-contain' : ''}`}>{children}</div>
);

export const Small = ({ children }: { children: ReactNode }) => <p className="mt-auto pt-4 text-[12px] leading-[18px] text-(--s-mute)">{children}</p>;

/** A choice of a few, as raised tabs with a bar of light under the one in force. */
export function Tabs<T extends string>({ id, options, value, onPick, className = '' }: { id: string; options: { value: T; label: string }[]; value: T; onPick: (v: T) => void; className?: string }) {
  return (
    <div className={`flex gap-1 rounded-[12px] bg-[#0b0f19]/70 p-1 ${className}`} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onPick(o.value)}
          className={`relative h-9 rounded-[9px] px-4 text-[14px] font-medium transition-colors duration-150 ${o.value === value ? 'text-[#10141d]' : 'text-(--s-ink2) hover:text-(--s-ink)'}`}
        >
          {o.value === value && <motion.span layoutId={id} className="absolute inset-0 rounded-[9px] bg-(--s-act)" transition={{ duration: 0.3, ease: EASE }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
