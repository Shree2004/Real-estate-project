import type { TimeOfDay } from '@re/shared';
import { useViewer } from '../../store/viewer';

const OPTIONS: { id: TimeOfDay; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];

/** The hour in the picture: day, sunset or night. */
export function TimeToggle({ className = '' }: { className?: string }) {
  const time = useViewer((s) => s.timeOfDay);
  const setTime = useViewer((s) => s.setTimeOfDay);
  return (
    <div className={`flex gap-1 rounded-[14px] p-1.5 ${className}`} role="radiogroup" aria-label="Time of day">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={time === o.id}
          onClick={() => setTime(o.id)}
          className={`h-9 flex-1 rounded-[9px] text-[14px] transition-[background-color,color] duration-150 ${
            time === o.id ? 'bg-(--s-pick) font-medium text-(--s-ink)' : 'text-(--s-ink2) hover:text-(--s-ink)'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
