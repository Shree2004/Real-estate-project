import { motion } from 'motion/react';
import type { TimeOfDay } from '@re/shared';
import { useViewer } from '../../store/viewer';

const OPTIONS: { id: TimeOfDay; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'evening', label: 'Evening' },
  { id: 'night', label: 'Night' },
];

export function TimeToggle() {
  const time = useViewer((s) => s.timeOfDay);
  const setTime = useViewer((s) => s.setTimeOfDay);
  return (
    <div className="glass pointer-events-auto relative flex rounded-full p-1" role="radiogroup" aria-label="Time of day">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={time === o.id}
          onClick={() => setTime(o.id)}
          className="relative z-10 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]"
        >
          {time === o.id && (
            <motion.span
              layoutId="time-pill"
              className="absolute inset-0 -z-10 rounded-full bg-white/12"
              transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            />
          )}
          <span className={time === o.id ? 'text-mist-100' : 'text-mist-500 hover:text-mist-300'}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
