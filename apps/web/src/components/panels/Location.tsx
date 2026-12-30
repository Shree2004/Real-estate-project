import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '@re/shared';
import type { AreaData } from './area';
import { AreaMap } from './AreaMap';
import { PlaceSign } from './signs';
import { Body, Small, Window } from './shell';

let kept: Promise<AreaData> | null = null;
const area = () =>
  (kept ??= fetch('/assets/map/map.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .catch((e) => {
      kept = null;
      throw e;
    }));

/** Where it is: the live map of the (imaginary) area, and the places round it, each a drive you can watch. */
export function Location({ project, onClose }: { project: Project; onClose: () => void }) {
  const loc = project.location;
  const [data, setData] = useState<AreaData | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const fail = useCallback(() => setFailed(true), []);
  useEffect(() => {
    let alive = true;
    area().then(
      (d) => alive && setData(d),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);

  // Picked on the map: its tile comes into view.
  useEffect(() => {
    list.current?.querySelector('[data-picked]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [picked]);

  // The drive under way, written straight to the tile: how far, and the minutes so far.
  const onDrive = useCallback((t: number) => {
    const tile = list.current?.querySelector<HTMLElement>('[data-picked]');
    if (!tile) return;
    // (Only the bar moves each frame, on a layer of its own; the figure changes when the minute does.)
    const bar = tile.querySelector<HTMLElement>('[data-bar]');
    if (bar) bar.style.transform = `scaleX(${t})`;
    const count = tile.querySelector('[data-min]');
    const minutes = String(Math.max(1, Math.round(Number(tile.dataset.picked) * t)));
    if (count && count.textContent !== minutes) count.textContent = minutes;
  }, []);

  if (!loc)
    return (
      <Window title="Location" onClose={onClose} className="h-40">
        <p className="absolute bottom-6 left-7 text-[15px] text-(--s-ink2)">Location details to follow.</p>
      </Window>
    );
  const stops = loc.nearby;

  return (
    <>
      <Window title="Location" onClose={onClose} className="h-[49%] min-h-[300px] bg-[#131b2c]">
        {data && !failed && <AreaMap data={data} stops={stops} picked={picked} onPick={setPicked} onDrive={onDrive} onFail={fail} />}
        {failed && <p className="absolute inset-0 grid place-items-center text-[14px] text-(--s-ink2)">The map didn&rsquo;t load. The places are listed below.</p>}
        {data && !failed && (
          <p className={`pointer-events-none absolute bottom-3 left-3 rounded-[5px] bg-[#0b0f19]/70 px-2 text-[13px] leading-6 text-(--s-ink2) transition-opacity duration-300 sm:left-5 ${picked ? 'opacity-0' : ''}`}>
            Tap a place to drive there<span className="max-sm:hidden">, drag to turn the map</span>
          </p>
        )}
        <p className="pointer-events-none absolute right-3 bottom-3 rounded-[5px] bg-[#0b0f19]/70 px-1.5 py-0.5 text-[11px] leading-4 text-(--s-ink2)">Imaginary map</p>
      </Window>
      <Body scrolls>
        <p className="text-[15px] leading-6 text-(--s-ink2)">{loc.address}</p>
        <ul ref={list} className="mt-4 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          {stops.map((n) => {
            const mine = n.name === picked;
            const km = data?.places[n.name]?.km;
            return (
              <li key={n.name} className="min-[420px]:last:odd:col-span-2">
                <button
                  type="button"
                  data-picked={mine ? n.minutes : undefined}
                  aria-pressed={mine}
                  onClick={() => setPicked(mine ? null : n.name)}
                  className={`relative flex h-16 w-full items-center gap-3 overflow-hidden rounded-[12px] px-3 text-left transition-[background-color] duration-150 ${mine ? 'sheet-card' : 'border border-transparent bg-(--s-raise) hover:bg-(--s-pick)'}`}
                >
                  <span className={`shrink-0 transition-colors duration-150 ${mine ? 'text-(--s-accent)' : 'text-(--s-ink2)'}`}>
                    <PlaceSign kind={n.kind} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[14px] leading-[18px]">{n.name}</span>
                    {km !== undefined && !mine && <span className="block text-[12px] leading-4 text-(--s-mute) tabular-nums">{km} km</span>}
                    {mine && <span className="block text-[12px] leading-4 text-(--s-accent) tabular-nums">{km !== undefined ? `${km} km by road` : n.kind}</span>}
                  </span>
                  <span className={`shrink-0 text-right tabular-nums ${mine ? 'text-(--s-accent)' : ''}`}>
                    <span key={mine ? 'run' : 'rest'} data-min className="block font-display text-[24px] leading-6">
                      {n.minutes}
                    </span>
                    <span className="block text-[11px] leading-3 text-(--s-mute)">min</span>
                  </span>
                  {mine && <span data-bar className="absolute inset-x-0 bottom-0 h-[3px] origin-left scale-x-0 bg-(--s-act) will-change-transform" />}
                </button>
              </li>
            );
          })}
          {/* (An imaginary address is nowhere to be found.) */}
          {!project.demo && (
            <li>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.address)}`}
                target="_blank"
                rel="noreferrer"
                className="flex h-16 items-center justify-between gap-3 rounded-[12px] border border-(--s-line) px-4 text-[14px] leading-[18px] font-medium transition-colors duration-150 hover:bg-(--s-raise)"
              >
                Open in Google Maps
                <svg viewBox="0 0 18 18" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M5.500 12.500l7-7M6.500 5.500h6v6" />
                </svg>
              </a>
            </li>
          )}
        </ul>
        <Small>{project.demo ? 'The address, the map and every place on it are made up.' : 'Distances are by road; the minutes are typical drive times.'}</Small>
      </Body>
    </>
  );
}
