import type { TimeOfDay } from '@re/shared';
import { useViewer } from '../../store/viewer';

const OPTIONS: { id: TimeOfDay; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];

/** The sun up, the sun going down, the moon: on an 18-unit square. */
const SIGN: Record<TimeOfDay, string> = {
  day: 'M9 5.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6ZM9 1.8v1.4M9 14.8v1.4M1.8 9h1.4M14.8 9h1.4M3.9 3.9l1 1M13.1 13.1l1 1M3.9 14.1l1-1M13.1 4.9l1-1',
  sunset: 'M5.4 11.6a3.6 3.6 0 0 1 7.2 0M1.8 11.6h14.4M4.6 14.6h8.8M9 3.4v2M3.6 5.9l1.3 1.3M14.4 5.9l-1.3 1.3',
  night: 'M14.8 10.9A6.2 6.2 0 0 1 7.1 3.2a6.2 6.2 0 1 0 7.7 7.7Z',
};

/** The hour in the picture: day, sunset or night. */
export function TimeToggle({ className = '' }: { className?: string }) {
  const time = useViewer((s) => s.timeOfDay);
  const setTime = useViewer((s) => s.setTimeOfDay);
  // On a slow line the picture takes a moment to follow.
  const coming = useViewer((s) => s.timeShown !== null && s.timeShown !== s.timeOfDay);
  return (
    <div className={`flex gap-1 rounded-[14px] p-1.5 ${className}`} role="radiogroup" aria-label="Time of day" aria-busy={coming}>
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={time === o.id}
          onClick={() => setTime(o.id)}
          className={`flex h-9 flex-1 items-center justify-center gap-2 rounded-[9px] text-[14px] transition-[background-color,color] duration-150 ${
            time === o.id ? 'bg-(--s-pick) font-medium text-(--s-ink)' : 'text-(--s-ink2) hover:text-(--s-ink)'
          }`}
        >
          <svg viewBox="0 0 18 18" className={`size-4 ${coming && time === o.id ? 'animate-pulse [animation-delay:.4s] [animation-duration:1.2s]' : ''}`} fill="none" stroke={time === o.id ? 'var(--s-accent)' : 'currentColor'} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={SIGN[o.id]} />
          </svg>
          {o.label}
        </button>
      ))}
    </div>
  );
}
