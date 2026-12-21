import type { ReactNode } from 'react';

/** A panel's heading: a small brass kicker over the title, and a close button. */
export function Head({ kicker, title, onClose }: { kicker: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
      <div>
        <div className="text-[10px] font-semibold tracking-[0.28em] text-brass-300 uppercase">{kicker}</div>
        <h2 className="mt-2 font-display text-[24px] leading-tight">{title}</h2>
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-white/8 text-white/80 transition-colors hover:bg-white/14 hover:text-white"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}

export const Body = ({ children }: { children: ReactNode }) => <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>;
export const Note = ({ children }: { children: ReactNode }) => <p className="mt-5 text-[10.5px] leading-relaxed text-white/40">{children}</p>;
