import { formatINR, type FloorSummary } from '@re/shared';
import { openText } from '../TowerSheet';

/** The floor you point at, floating beside the tower and tied to its floor by a line. */
export function FloorCard({
  summary: s,
  anchor,
  at,
  small = false,
}: {
  summary: FloorSummary;
  /** Where the line starts, on the building (px). */
  anchor: [number, number];
  /** Left-centre of the card (px). */
  at: [number, number];
  /** Little room beside the tower: leave out the sizes. */
  small?: boolean;
}) {
  const beds = [...new Set(s.units.map((u) => u.type.beds))].sort((a, b) => a - b);
  const areas = s.units.map((u) => u.type.carpetArea);
  const lo = Math.min(...areas).toLocaleString('en-IN');
  const hi = Math.max(...areas).toLocaleString('en-IN');
  // The line may run at an angle when the card steps aside (round the tower arrow, say).
  const dx = at[0] - anchor[0];
  const dy = at[1] - anchor[1];

  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute h-px origin-left bg-brass-300" style={{ left: anchor[0], top: anchor[1], width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }} />
      <div className="absolute size-[7px] -translate-1/2 rounded-full bg-brass-300" style={{ left: anchor[0], top: anchor[1] }} />

      {/* Counter-scaled (--unlean, set by the stage) so the card keeps its size while the view leans in. */}
      <div className="absolute origin-top-left" style={{ left: at[0], top: at[1], transform: 'scale(var(--unlean, 1))' }}>
        <div className="sheet absolute top-0 left-0 flex -translate-y-1/2 items-center gap-4 rounded-[16px] py-4 pr-5 pl-5 whitespace-nowrap">
          <div>
            <span className="block text-[13px] leading-4 text-(--s-ink2)">Floor</span>
            <span className="mt-1 block font-display text-[40px] leading-9 tabular-nums">{s.floorNumber}</span>
          </div>
          <div className="w-px self-stretch bg-(--s-line)" />
          <div>
            <p className={`text-[15px] leading-5 font-medium ${s.available ? 'text-(--s-open)' : 'text-(--s-ink2)'}`}>{openText(s)}</p>
            {!small && (
              <p className="mt-0.5 text-[13px] leading-5 text-(--s-ink2)">
                {beds.join(' and ')} BHK, {lo === hi ? lo : `${lo} to ${hi}`} sq ft
              </p>
            )}
            {s.minPrice !== null && <p className="mt-0.5 text-[15px] leading-5 tabular-nums">from {formatINR(s.minPrice)}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
