import type { TimeOfDay } from '@re/shared';
import { useViewer } from '../store/viewer';
import day from '../assets/dusk-day.webp';
import night from '../assets/dusk-night.webp';
import sunset from '../assets/dusk-sunset.webp';

const SKY: Record<TimeOfDay, string> = { day, sunset, night };

/** Behind the plan and the 3D home: the front page's own sky at the hour picked there, dim and out of focus. */
export function Backdrop() {
  const time = useViewer((s) => s.timeOfDay);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `linear-gradient(rgb(12 15 23 / .34), rgb(12 15 23 / .46)), url(${SKY[time]})` }}>
      {/* A trace of grain, so the soft sky doesn't show in bands. */}
      <div className="grain absolute inset-0 opacity-[0.05]" />
    </div>
  );
}
