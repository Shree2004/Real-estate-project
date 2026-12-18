import { useCallback, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { NavBar } from '../../components/NavBar';
import { useProject } from '../../data/useProject';
import { useViewer } from '../../store/viewer';
import { FloorDetails } from './FloorDetails';
import { FloorRail } from './FloorRail';
import { HeroStage, type HeroHandle } from './hero/HeroStage';
import { TowerArrow } from './TowerSwitcher';

/** S1 — the tower photograph with floor picking. */
export function TowerPage() {
  const project = useProject();
  const [params, setParams] = useSearchParams();
  // Camera stops; each centres one tower.
  const views = useMemo(() => project.views ?? project.towers.map((t) => ({ id: t.id, towerId: t.id })), [project]);
  const viewParam = Number(params.get('view'));
  const viewIndex = Number.isInteger(viewParam) && params.get('view') !== null && viewParam >= 0 && viewParam < views.length
    ? viewParam
    : Math.max(0, views.findIndex((v) => v.towerId === params.get('tower')));
  const tower = project.towers.find((t) => t.id === views[viewIndex].towerId) ?? project.towers[0];
  const navigate = useNavigate();
  const location = useLocation();
  const returnFrom = (location.state as { fromFloor?: number } | null)?.fromFloor;
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const clearDetails = useViewer((s) => s.clearDetails);
  const time = useViewer((s) => s.timeOfDay);
  const stage = useRef<HeroHandle>(null);
  const [zooming, setZooming] = useState(Boolean(returnFrom));
  const [turning, setTurning] = useState(false);

  // The arrow turns forward to the next view; at the last one it points back and the camera
  // retraces its way (a reverse turn, never the long way round).
  const nextView = views.length > 1 ? (viewIndex < views.length - 1 ? viewIndex + 1 : viewIndex - 1) : null;
  const back = nextView !== null && nextView < viewIndex;
  const nextTower = nextView === null ? null : (project.towers.find((t) => t.id === views[nextView].towerId) ?? null);
  const turnNext = useCallback(() => {
    if (!stage.current || turning || nextView === null) return;
    setTurning(true);
    stage.current.turn(nextView, () => {
      setParams({ view: String(nextView) }, { replace: true });
      setTurning(false);
    });
  }, [nextView, setParams, turning]);

  const openFloor = useCallback((n: number) => stage.current?.zoomTo(n), []);
  const enterFloor = useCallback(
    (n: number) => {
      setHovered(null);
      navigate(`/floor/${n}?tower=${tower.id}&view=${viewIndex}`);
    },
    [navigate, setHovered, tower.id, viewIndex],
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
        views={views}
        viewIndex={viewIndex}
        onTowerClick={turnNext}
        onEmptyClick={clearDetails}
      />

      {/* Soft shade at the top keeps the header legible over a bright sky. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-ink-950/45 to-transparent" />

      <div className={`pointer-events-none absolute inset-0 ${chrome}`}>
        <NavBar project={project} />
        <FloorDetails project={project} tower={tower} onOpen={openFloor} />
        <FloorRail project={project} tower={tower} onOpen={openFloor} />
        <TowerArrow
          to={nextTower}
          back={back}
          busy={turning}
          onTurn={turnNext}
          className="absolute top-1/2 right-3 z-20 -translate-y-1/2 md:right-16 lg:right-20"
        />

        <footer className="absolute bottom-2.5 left-6 z-10 hidden text-[9px] tracking-[0.22em] text-white/55 uppercase md:block lg:left-8">
          RERA {project.reraNo} ·{' '}
          {tower.elevation.credit ? (
            <>
              Photo{' '}
              <a
                className="pointer-events-auto underline-offset-2 hover:text-white hover:underline"
                href={tower.elevation.credit.url}
                target="_blank"
                rel="noreferrer"
              >
                {tower.elevation.credit.author} / {tower.elevation.credit.source}
              </a>
            </>
          ) : (
            "Artist's impression"
          )}
        </footer>
      </div>
    </div>
  );
}
