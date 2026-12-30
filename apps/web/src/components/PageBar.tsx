import { motion } from 'motion/react';
import type { ReactNode } from 'react';

/** Paths of the few signs used on the controls, on an 18-unit square. */
const SIGN = {
  back: 'M14.5 9h-11M8 4.5 3.5 9 8 13.5',
  left: 'M11 4.5 6.5 9l4.5 4.5',
  right: 'M7 4.5 11.5 9 7 13.5',
  up: 'M4.5 11 9 6.5l4.5 4.5',
  down: 'M4.5 7 9 11.5 13.5 7',
  close: 'M5 5l8 8M13 5l-8 8',
  turnLeft: 'M3.9 9a5.3 5.3 0 1 0 1.7-3.9M3.6 2.9v2.6h2.6',
  turnRight: 'M14.1 9a5.3 5.3 0 1 1-1.7-3.9M14.4 2.9v2.6h-2.6',
};

export function Sign({ name }: { name: keyof typeof SIGN }) {
  return (
    <svg viewBox="0 0 18 18" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={SIGN[name]} />
    </svg>
  );
}

export function IconButton({ sign, label, onClick, disabled }: { sign: keyof typeof SIGN; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="grid size-10 shrink-0 place-items-center rounded-[10px] transition-colors duration-150 hover:bg-(--s-raise) disabled:pointer-events-none disabled:opacity-35"
    >
      <Sign name={sign} />
    </button>
  );
}

/** The bar at the top left of every page inside the tower: the way back, where you are, and what lies next to it. */
export function PageBar({
  back,
  onBack,
  title,
  note,
  children,
  className = '',
}: {
  /** Where the arrow leads, for screen readers. */
  back: string;
  onBack: () => void;
  title: string;
  note: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`sheet flex min-w-0 items-center gap-2 rounded-[16px] p-2 max-md:gap-1 max-md:rounded-[14px] max-md:p-[3px] ${className}`}>
      <IconButton sign="back" label={back} onClick={onBack} />
      <div className="min-w-0 flex-1">
        <motion.h1 key={title} className="truncate font-display text-[20px] leading-6 tabular-nums max-md:text-[17px] max-md:leading-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
          {title}
        </motion.h1>
        <p className="truncate text-[13px] leading-4 text-(--s-ink2) tabular-nums max-md:text-[12px] max-md:leading-[14px]">{note}</p>
      </div>
      {children}
    </div>
  );
}

/** A choice between a few things, the one in force raised. `id` keeps its highlight apart from others on the page. */
export function Segment<T extends string>({ id, options, value, onPick, className = '' }: { id: string; options: { value: T; label: string; name?: string }[]; value: T; onPick: (v: T) => void; className?: string }) {
  return (
    <div className={`flex ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.name}
          onClick={() => onPick(o.value)}
          className={`relative h-10 min-w-10 rounded-[10px] px-3 text-[15px] whitespace-nowrap transition-colors duration-150 ${o.value === value ? 'font-medium text-(--s-ink)' : 'text-(--s-ink2) hover:text-(--s-ink)'}`}
        >
          {o.value === value && <motion.span layoutId={id} className="absolute inset-0 rounded-[10px] bg-(--s-pick)" transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
