import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { NavBar } from '../../components/NavBar';
import { useProject } from '../../data/useProject';
import { useViewer } from '../../store/viewer';
import { HeroStage, type HeroHandle } from './hero/HeroStage';
import { LevelScale, type Levels } from './LevelScale';
import { TowerSheet } from './TowerSheet';
import { TowerArrow } from './TowerSwitcher';
import { Opening, openingDue } from './opening/Opening';

/** How much of the page the sheet takes on the left (px); on small screens it lies along the bottom. */
function useSheetWidth() {
  const width = () => {
    const { innerWidth: w, innerHeight: h } = window;
    if (w < 1024) return 0;
    if (w < 1280) return 356;
    // In a low window the sheet closes up (index.css: short), and is narrower too.
    return h < 860 ? 392 : Math.round(Math.min(458, Math.max(392, w * 0.286)));
  };
  const [w, setW] = useState(width);
  useEffect(() => {
    const on = () => setW(width());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

/**
 * S1 — the towers, the one in view in the middle of the page and the other a touch out of
 * focus behind it. Over the picture, dark glass: the words on a tall sheet at the left, a scale of
 * the tower's levels, and beside the tower the floor you point at.
 */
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
  /** The site was opened on this page: it starts at the door (opening/Opening.tsx). */
  const [byDoor] = useState(openingDue);
  const [atDoor, setAtDoor] = useState(byDoor);
  const [loaded, setLoaded] = useState(false);
  const returnFrom = byDoor ? undefined : (location.state as { fromFloor?: number } | null)?.fromFloor;
  const hovered = useViewer((s) => s.hoveredFloor);
  const setHovered = useViewer((s) => s.setHoveredFloor);
  const clearDetails = useViewer((s) => s.clearDetails);
  const time = useViewer((s) => s.timeOfDay);
  const stage = useRef<HeroHandle>(null);
  const [zooming, setZooming] = useState(Boolean(returnFrom));
  const [turning, setTurning] = useState(false);
  const [levels, setLevels] = useState<Levels | null>(null);
  const [onScale, setOnScale] = useState(false);
  const sheet = useSheetWidth();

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

  const onReady = useCallback(() => setLoaded(true), []);
  const openFloor = useCallback((n: number) => stage.current?.zoomTo(n), []);
  const enterFloor = useCallback(
    (n: number) => {
      setHovered(null);
      navigate(`/floor/${n}?tower=${tower.id}&view=${viewIndex}`);
    },
    [navigate, setHovered, tower.id, viewIndex],
  );

  // UI chrome steps aside while the camera flies in or out.
  const chrome = `transition-opacity duration-500 ${zooming || atDoor ? 'pointer-events-none opacity-0' : 'opacity-100'}`;

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-900" style={{ '--sheet': `${sheet}px` } as CSSProperties}>
      <Opening stage={stage} ready={loaded} onGo={() => stage.current?.open()} onArrive={() => setAtDoor(false)}>
      <HeroStage
        ref={stage}
        behindDoor={atDoor}
        onReady={onReady}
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
        inset={sheet}
        compact={sheet === 0}
        quiet={onScale}
        onLevels={setLevels}
        onTowerClick={turnNext}
        onEmptyClick={clearDetails}
      />
      </Opening>

      {/* Soft shade at the top keeps the links legible over a bright sky. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-ink-950/50 to-transparent transition-opacity duration-500" style={{ opacity: atDoor ? 0 : 1 }} />

      <TowerSheet project={project} tower={tower} view={viewIndex} onOpen={openFloor} away={zooming || atDoor} />

      <div className={`pointer-events-none absolute inset-0 z-30 ${chrome}`}>
        {levels && (
          <div className={`absolute inset-0 transition-opacity duration-300 ${turning ? 'opacity-0' : ''}`}>
            <LevelScale project={project} tower={tower} levels={levels} onOpen={openFloor} onUse={setOnScale} />
          </div>
        )}
        <NavBar project={project} />
        <TowerArrow to={nextTower} back={back} busy={turning} onTurn={turnNext} className="absolute top-1/2 right-5 z-20 -translate-y-1/2 lg:right-8" />

        {tower.elevation.credit && (
          <p className="absolute right-8 bottom-3 hidden text-[12px] text-white/70 lg:block">
            Photo{' '}
            <a className="pointer-events-auto underline-offset-2 hover:text-white hover:underline" href={tower.elevation.credit.url} target="_blank" rel="noreferrer">
              {tower.elevation.credit.author} / {tower.elevation.credit.source}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
