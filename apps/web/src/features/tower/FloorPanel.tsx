import { AnimatePresence, motion } from "motion/react";
import {
  floorSummary,
  formatArea,
  formatINR,
  type Project,
  type Tower,
  type UnitStatus,
} from "@re/shared";
import { useViewer } from "../../store/viewer";

const STATUS_LABEL: Record<UnitStatus, string> = {
  available: "Available",
  hold: "On hold",
  sold: "Sold",
};
const STATUS_BG: Record<UnitStatus, string> = {
  available: "bg-status-available",
  hold: "bg-status-hold",
  sold: "bg-status-sold",
};

/** Left info panel: intro text, then live details for the hovered floor. */
export function FloorPanel({
  project,
  tower,
  onOpen,
}: {
  project: Project;
  tower: Tower;
  onOpen: (n: number) => void;
}) {
  const hovered = useViewer((s) => s.hoveredFloor);
  const summary =
    hovered !== null ? floorSummary(project, tower.id, hovered) : null;
  const totalAvailable = project.units.filter(
    (u) => u.towerId === tower.id && u.status === "available",
  ).length;

  return (
    <>
      <MobileSheet
        project={project}
        tower={tower}
        onOpen={onOpen}
        summary={summary}
        totalAvailable={totalAvailable}
      />
      <aside className="glass pointer-events-auto absolute left-6 top-1/2 z-20 hidden w-[340px] -translate-y-1/2 rounded-3xl p-7 md:block lg:left-10">
        <p className="eyebrow hidden md:block">
          {project.name} · {tower.name}
        </p>
        <h1 className="font-display text-2xl font-light leading-tight md:mt-3 md:text-[2.4rem]">
          Choose your <em className="text-brass-300">floor</em>
        </h1>
        <p className="mt-2 text-sm text-mist-300">
          <span className="hidden md:inline">
            Hover over the tower and click a floor to see its homes.
          </span>
          <span className="md:hidden">
            Tap a floor to preview it, then tap again to open it.
          </span>
        </p>
        <div className="my-4 h-px md:my-5 bg-gradient-to-r from-brass-500/60 via-white/10 to-transparent" />

        <div className="relative md:min-h-[150px]">
          <AnimatePresence mode="wait" initial={false}>
            {summary ? (
              <motion.div
                key={summary.floorNumber}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="flex items-baseline gap-3">
                  <span className="eyebrow">Floor</span>
                  <span className="font-display text-5xl font-light tabular-nums text-mist-100">
                    {summary.floorNumber}
                  </span>
                </div>
                <p className="mt-3 text-[15px] text-mist-100">
                  <strong className="font-semibold text-status-available">
                    {summary.available}
                  </strong>{" "}
                  of {summary.total} homes available
                </p>
                <div className="mt-3 flex gap-1.5">
                  {summary.units.map((u) => (
                    <div key={u.id} className="flex-1">
                      <div
                        className={`h-1.5 rounded-full ${STATUS_BG[u.status]}`}
                      />
                      <div className="mt-1.5 text-[10px] text-mist-500">
                        {u.slotCode} · {u.type.name.replace(" + Study", "+")}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-sm text-mist-300">
                  From {formatArea(summary.minArea)} carpet
                  {summary.minPrice !== null && (
                    <> · {formatINR(summary.minPrice)} onwards</>
                  )}
                </p>
                <button
                  onClick={() => onOpen(summary.floorNumber)}
                  className="group mt-5 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-brass-400 hover:text-brass-300"
                >
                  Open floor {summary.floorNumber}
                  <span className="transition-transform group-hover:translate-x-1">
                    →
                  </span>
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                <div className="flex items-baseline gap-3">
                  <span className="font-display text-5xl font-light tabular-nums">
                    {totalAvailable}
                  </span>
                  <span className="text-sm text-mist-300">
                    homes available across {tower.floors.length} floors
                  </span>
                </div>
                <ul className="mt-5 hidden space-y-2 text-xs text-mist-300 md:block">
                  {(["available", "hold", "sold"] as UnitStatus[]).map((s) => (
                    <li key={s} className="flex items-center gap-2">
                      <span className={`size-2 rounded-full ${STATUS_BG[s]}`} />
                      {STATUS_LABEL[s]}
                    </li>
                  ))}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <p className="mt-4 hidden text-[10px] text-mist-500 md:block">
          Availability and prices are sample data for this demo.
        </p>
      </aside>
    </>
  );
}

/** Phones: a short sheet so the whole tower stays visible above it. */
function MobileSheet({
  project,
  tower,
  onOpen,
  summary,
  totalAvailable,
}: {
  project: Project;
  tower: Tower;
  onOpen: (n: number) => void;
  summary: ReturnType<typeof floorSummary> | null;
  totalAvailable: number;
}) {
  return (
    <aside className="glass pointer-events-auto absolute inset-x-3 bottom-3 z-20 rounded-3xl px-5 py-4 md:hidden">
      <AnimatePresence mode="wait" initial={false}>
        {summary ? (
          <motion.div
            key={summary.floorNumber}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="flex items-center gap-4"
          >
            <div className="flex items-baseline gap-2">
              <span className="eyebrow">Floor</span>
              <span className="font-display text-4xl font-light tabular-nums">
                {summary.floorNumber}
              </span>
            </div>
            <div className="min-w-0 flex-1 text-[13px] leading-snug text-mist-300">
              <strong className="font-semibold text-status-available">
                {summary.available}
              </strong>{" "}
              of {summary.total} available
              {summary.minPrice !== null && (
                <div className="truncate text-xs">
                  From {formatINR(summary.minPrice)}
                </div>
              )}
            </div>
            <button
              onClick={() => onOpen(summary.floorNumber)}
              className="rounded-full bg-brass-400 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-950"
            >
              Open →
            </button>
          </motion.div>
        ) : (
          <motion.div
            key="idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <p className="eyebrow">
              {project.name} · {tower.name}
            </p>
            <p className="mt-1.5 text-sm text-mist-100">
              <span className="font-display text-2xl font-light tabular-nums">
                {totalAvailable}
              </span>{" "}
              homes available · tap a floor
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
