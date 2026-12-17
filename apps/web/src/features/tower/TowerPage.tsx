import { useCallback, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { NavBar } from '../../components/NavBar';
import { useProject } from '../../data/useProject';
import { useViewer } from '../../store/viewer';
import { FloorPanel } from './FloorPanel';
import { FloorRail } from './FloorRail';
import { TimeToggle } from './TimeToggle';
import { HeroStage, type HeroHandle } from './hero/HeroStage';

/** S1 — the tower photograph with floor picking. */
export function TowerPage() {
  const project = useProject();
  const tower = project.towers[0];
  const navigate = useNavigate();
  const location = useLocation();
  const returnFrom = (location.state as { fromFloor?: number } | null)?.fromFloor;
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const time = useViewer((s) => s.timeOfDay);
  const stage = useRef<HeroHandle>(null);
  const [zooming, setZooming] = useState(Boolean(returnFrom));

  const openFloor = useCallback((n: number) => stage.current?.zoomTo(n), []);
  const enterFloor = useCallback(
    (n: number) => {
      setHovered(null);
      navigate(`/floor/${n}`);
    },
    [navigate, setHovered],
  );

  // UI chrome steps aside while the camera flies in or out.
  const chrome = `transition-opacity duration-500 ${zooming ? 'pointer-events-none opacity-0' : 'opacity-100'}`;

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-900">
      <HeroStage
        ref={stage}
        project={project}
        tower={tower}
        time={time}
        hovered={hovered}
        onHover={setHovered}
        onEnterFloor={enterFloor}
        onZoomStart={() => setZooming(true)}
        onZoomEnd={() => setZooming(false)}
        returnFrom={returnFrom}
      />

      {/* Soft edge gradients keep overlays legible over a bright sky. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-ink-950/50 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[460px] bg-gradient-to-r from-ink-950/40 to-transparent md:block" />

      <div className={`pointer-events-none absolute inset-0 ${chrome}`}>
        <NavBar project={project} />
        <FloorPanel project={project} tower={tower} onOpen={openFloor} />
        <FloorRail project={project} tower={tower} onOpen={openFloor} />

        <div className="absolute left-1/2 top-20 z-20 -translate-x-1/2 md:bottom-6 md:left-auto md:right-6 md:top-auto md:translate-x-0 lg:right-10">
          <TimeToggle />
        </div>
        <p className="absolute bottom-7 left-1/2 z-10 hidden -translate-x-1/2 text-[10px] uppercase tracking-[0.28em] text-mist-100/80 lg:block">
          Hover over a floor to explore
        </p>
        <footer className="absolute bottom-2 left-6 z-10 hidden text-[9px] uppercase tracking-[0.24em] text-mist-300/60 md:block lg:left-10">
          Demo concept · RERA {project.reraNo} · Photo{' '}
          <a
            className="pointer-events-auto underline-offset-2 hover:underline"
            href={tower.elevation.credit.url}
            target="_blank"
            rel="noreferrer"
          >
            {tower.elevation.credit.author} / {tower.elevation.credit.source}
          </a>
        </footer>
      </div>
    </div>
  );
}
