import { formatINR, type FloorSummary } from '@re/shared';

/** "2, 3 & 4" */
const joinList = (xs: (string | number)[]) =>
  xs.length < 2 ? String(xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} & ${xs[xs.length - 1]}`;

/** Compact light card that sits beside the hovered floor, tied to it by a hairline. */
export function FloorCard({
  summary,
  anchor,
  at,
}: {
  summary: FloorSummary;
  /** Where the hairline starts, on the building (px). */
  anchor: [number, number];
  /** Left-centre of the card (px). */
  at: [number, number];
}) {
  const { units } = summary;
  const penthouse = units.every((u) => u.type.name === 'Penthouse');
  const codes = units.map((u) => u.slotCode);
  const title = penthouse
    ? 'Penthouse Residences'
    : `Residences ${codes.length > 2 ? `${codes[0]} – ${codes[codes.length - 1]}` : joinList(codes)}`;
  const beds = [...new Set(units.map((u) => u.type.beds))].sort((a, b) => a - b);
  const areas = units.map((u) => u.type.carpetArea);
  const lo = Math.min(...areas).toLocaleString('en-IN');
  const hi = Math.max(...areas).toLocaleString('en-IN');
  const spec = `${joinList(beds)} BHK  ·  ${lo === hi ? lo : `${lo} – ${hi}`} sq ft`;
  const soldOut = summary.available === 0;
  // The hairline may run at an angle when the card steps aside (e.g. round the tower arrow).
  const dx = at[0] - anchor[0];
  const dy = at[1] - anchor[1];

  return (
    <div className="pointer-events-none absolute inset-0">
      {/* Hairline from the floor to the card. */}
      <div
        className="absolute h-px origin-left"
        style={{ left: anchor[0], top: anchor[1], width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }}
      >
        <div className="size-full origin-left animate-[lineIn_.35s_var(--ease-out-soft)] bg-white/80" />
      </div>
      <div
        className="absolute size-[7px] -translate-1/2 rounded-full border border-white bg-white/30"
        style={{ left: anchor[0], top: anchor[1] }}
      />

      {/* Counter-scaled (--unlean, set by the stage) so the card keeps its size while the view leans in. */}
      <div className="absolute origin-top-left" style={{ left: at[0], top: at[1], transform: 'scale(var(--unlean, 1))' }}>
      <div
        key={summary.floorNumber}
        className="absolute top-0 left-0 flex -translate-y-1/2 animate-[cardIn_.3s_var(--ease-out-soft)] items-stretch rounded-[14px] bg-[#f7f4ee]/95 py-3.5 pr-5 pl-4 text-[#1d2029] shadow-[0_18px_40px_-14px_rgba(0,0,0,.55)] backdrop-blur-md"
      >
        <div className="flex w-12 flex-col justify-between">
          <span className="text-[10px] font-medium text-[#8a8579]">Floor</span>
          <span className="text-[30px] leading-none font-medium tracking-tight tabular-nums">{summary.floorNumber}</span>
        </div>
        <div className="mx-4 w-px bg-[#e2dccf]" />
        <div className="min-w-0 py-px">
          <p className="text-[14px] leading-tight font-semibold whitespace-nowrap">{title}</p>
          <p className="mt-1 text-[11.5px] leading-tight whitespace-pre text-[#5d606b]">{spec}</p>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] leading-tight whitespace-nowrap text-[#7d7f88]">
            <span className={`size-1.5 rounded-full ${soldOut ? 'bg-[#b3aca0]' : 'bg-[#5f9a6a]'}`} />
            {soldOut ? (
              // Homes on hold may come back, so that isn't sold out.
              units.some((u) => u.status === 'hold') ? 'None available, some on hold' : 'Sold out'
            ) : (
              <>
                {summary.available} of {summary.total} available
                {summary.minPrice !== null && <> · From {formatINR(summary.minPrice)}</>}
              </>
            )}
          </p>
        </div>
      </div>
      </div>
    </div>
  );
}
