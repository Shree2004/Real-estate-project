import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { mirrorLayout, type Side } from '@re/shared';
import { useProject } from '../../data/useProject';

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

const COMPASS: Record<Side, string> = { top: 'North', right: 'East', bottom: 'South', left: 'West' };

/** The home in the URL, with its tower, floor plate, slot and layout as placed on the floor. */
export function useHome() {
  const { unit: id } = useParams();
  const [params] = useSearchParams();
  const project = useProject();
  const unit = project.units.find((u) => u.id === id);
  const tower = unit && project.towers.find((t) => t.id === unit.towerId);
  const plate = unit && tower && project.floorPlates.find((p) => p.id === tower.floors[unit.floorNumber - 1]?.floorPlateId);
  const slot = plate?.slots.find((s) => s.code === unit?.slotCode);
  const type = unit && project.unitTypes.find((t) => t.id === unit.unitTypeId);
  const layout = useMemo(
    () => (type?.layout ? mirrorLayout(type.layout, !!slot?.place?.mirrorX, !!slot?.place?.mirrorY) : null),
    [type, slot],
  );
  const view = params.get('view');
  const query = `tower=${tower?.id}${view !== null ? `&view=${view}` : ''}`;
  const edges: Record<Side, string> = plate?.layout?.edges ?? COMPASS;
  return { project, unit, tower, plate, slot, type, layout, query, edges };
}
