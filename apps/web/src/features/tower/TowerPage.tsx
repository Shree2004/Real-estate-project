import { useCallback, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { NavBar } from '../../components/NavBar';
import { useProject } from '../../data/useProject';
import { useViewer } from '../../store/viewer';
import { FloorDetails } from './FloorDetails';
import { FloorRail } from './FloorRail';
import { HeroStage, type HeroHandle } from './hero/HeroStage';
import { TowerSwitcher } from './TowerSwitcher';

/** S1 — the tower photograph with floor picking. */
export function TowerPage() {
  const project = useProject();
  const [params, setParams] = useSearchParams();
  const index = Math.max(0, project.towers.findIndex((t) => t.id === params.get('tower')));
  const tower = project.towers[index];
  const navigate = useNavigate();
  const location = useLocation();
  const returnFrom = (location.state as { fromFloor?: number } | null)?.fromFloor;
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const time = useViewer((s) => s.timeOfDay);
  const stage = useRef<HeroHandle>(null);
  const [zooming, setZooming] = useState(Boolean(returnFrom));
  const [turning, setTurning] = useState(false);

  // Orbit to the previous or next tower; the tower swaps at the peak of the turn.
  const turnTower = useCallback(
    (dir: 1 | -1) => {
      if (!stage.current || turning) return;
      const next = project.towers[(index + dir + project.towers.length) % project.towers.length];
      setTurning(true);
      stage.current.turn(dir, () => setParams({ tower: next.id }, { replace: true }));
      setTimeout(() => setTurning(false), 1300);
    },
    [index, project.towers, setParams, turning],
  );

  const openFloor = useCallback((n: number) => stage.current?.zoomTo(n), []);
  const enterFloor = useCallback(
    (n: number) => {
      setHovered(null);
      navigate(`/floor/${n}?tower=${tower.id}`);
    },
    [navigate, setHovered, tower.id],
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
        mobileTop={project.towers.length > 1 ? 140 : 84}
      />

      {/* Soft shade at the top keeps the header legible over a bright sky. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-ink-950/45 to-transparent" />

      <div className={`pointer-events-none absolute inset-0 ${chrome}`}>
        <NavBar project={project} />
        <FloorDetails project={project} tower={tower} onOpen={openFloor} />
        <FloorRail project={project} tower={tower} onOpen={openFloor} />
        <TowerSwitcher
          towers={project.towers}
          index={index}
          busy={turning}
          onTurn={turnTower}
          className="absolute top-[78px] left-1/2 z-20 -translate-x-1/2 lg:top-auto lg:bottom-7"
        />

        <footer className="absolute bottom-2.5 left-6 z-10 hidden text-[9px] tracking-[0.22em] text-white/55 uppercase md:block lg:left-8">
          RERA {project.reraNo} · Photo{' '}
          <a
            className="pointer-events-auto underline-offset-2 hover:text-white hover:underline"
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
