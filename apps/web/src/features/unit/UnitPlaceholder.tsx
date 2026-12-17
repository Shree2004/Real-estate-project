import { motion } from 'motion/react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { facingShort, formatArea, formatINR } from '@re/shared';
import { useProject } from '../../data/useProject';

/** Stand-in until Step 3 (the home in 3D). */
export function UnitPlaceholder() {
  const { unit: id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const project = useProject();
  const unit = project.units.find((u) => u.id === id);
  if (!unit) return <Navigate to="/" replace />;
  const type = project.unitTypes.find((t) => t.id === unit.unitTypeId)!;
  const tower = project.towers.find((t) => t.id === unit.towerId)!;
  const plate = project.floorPlates.find((p) => p.id === tower.floors[unit.floorNumber - 1]?.floorPlateId);
  const slot = plate?.slots.find((s) => s.code === unit.slotCode);
  const view = params.get('view');
  const back = () => navigate(`/floor/${unit.floorNumber}?tower=${tower.id}${view !== null ? `&view=${view}` : ''}`);

  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-ink-900 p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(60% 50% at 50% 50%, rgba(240,207,150,.12), transparent 70%), radial-gradient(120% 90% at 50% 0%, #14203a, #0a0f1c 70%)' }}
      />
      <motion.div
        className="glass-strong relative w-full max-w-md rounded-[24px] p-8"
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="text-[10px] font-semibold tracking-[0.26em] text-white/55 uppercase">
          {tower.name} · Floor {unit.floorNumber} · Home {unit.id}
        </p>
        <h1 className="mt-2 font-display text-[32px] leading-tight font-light text-white">{type.name}</h1>
        <p className="mt-1 text-[13px] text-white/60 tabular-nums">
          {formatArea(type.carpetArea)} · {type.beds} bed · {type.baths} bath{slot ? ` · faces ${facingShort(slot.facing)}` : ''} · {formatINR(unit.price)}
        </p>
        <p className="mt-6 text-[13.5px] text-white/70">The 3D walk-round of this home comes in Step 3.</p>
        <button onClick={back} className="mt-7 flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-brass-300 uppercase">
          ← Back to floor {unit.floorNumber}
        </button>
      </motion.div>
    </div>
  );
}
