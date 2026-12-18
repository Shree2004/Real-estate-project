import { useId } from 'react';
import { motion } from 'motion/react';
import type { TimeOfDay } from '@re/shared';
import { useViewer } from '../../store/viewer';

const OPTIONS: { id: TimeOfDay; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];

/** Day, sunset or night, as a segmented control sized to sit on frosted glass. */
export function TimeToggle({ className = '' }: { className?: string }) {
  const time = useViewer((s) => s.timeOfDay);
  const setTime = useViewer((s) => s.setTimeOfDay);
  // Its own id: the page has two toggles (desktop and phone), and a shared one makes the pill jump between them.
  const seg = useId();
  return (
    <div className={`flex rounded-full border border-white/12 bg-ink-950/35 p-1 ${className}`} role="radiogroup" aria-label="Time of day">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={time === o.id}
          onClick={() => setTime(o.id)}
          className={`relative flex-1 rounded-full px-3.5 py-2 text-[12px] font-medium tracking-[0.04em] transition-colors duration-300 ${
            time === o.id ? 'text-ink-950' : 'text-white/65 hover:text-white'
          }`}
        >
          {time === o.id && (
            <motion.span
              layoutId={`time-seg-${seg}`}
              className="absolute inset-0 rounded-full bg-white/90 shadow-[0_2px_10px_rgba(0,0,0,.18)]"
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
