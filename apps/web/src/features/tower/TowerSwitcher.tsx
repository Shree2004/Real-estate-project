import type { Tower } from '@re/shared';

/**
 * To the other view round the estate: names the tower that will be in the middle and turns the
 * camera to it. It stays on the right; going back, its arrow points left.
 */
export function TowerArrow({
  to,
  back = false,
  busy,
  onTurn,
  className = '',
}: {
  to: Tower | null;
  /** The turn goes back the way the camera came: the arrow points left. */
  back?: boolean;
  busy: boolean;
  onTurn: () => void;
  className?: string;
}) {
  if (!to) return null;
  return (
    <button
      type="button"
      onClick={onTurn}
      disabled={busy}
      aria-label={`Go to ${to.name}`}
      className={`sheet pointer-events-auto flex h-12 items-center gap-3 rounded-[10px] px-4 text-left transition-[opacity,transform] duration-200 active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      <span className="hidden sm:block">
        <span className="block text-[15px] leading-5 font-medium">{to.name}</span>
        <span className="block text-[12px] leading-4 text-(--s-ink2)">{to.floors.length} floors</span>
      </span>
      <svg viewBox="0 0 18 18" className="size-[18px]" style={{ transform: back ? 'scaleX(-1)' : undefined }} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3.5 9h11M10 4.5 14.5 9 10 13.5" />
      </svg>
    </button>
  );
}
