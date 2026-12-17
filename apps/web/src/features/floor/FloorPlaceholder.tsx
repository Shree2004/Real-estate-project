import { motion } from 'motion/react';
import { useNavigate, useParams } from 'react-router-dom';

/** Placeholder until Step 2 (floor plan screen). Arrives from the tower fly-in. */
export function FloorPlaceholder() {
  const { floor } = useParams();
  const navigate = useNavigate();
  const n = Number(floor);
  return (
    <div className="relative grid min-h-full place-items-center overflow-hidden bg-ink-900 p-8">
      {/* Continues the fly-in: light from the floor we just entered settles. */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(60% 40% at 50% 50%, rgba(240,207,150,.16), transparent 70%)' }}
        initial={{ opacity: 1, scale: 1.4 }}
        animate={{ opacity: 0.5, scale: 1 }}
        transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
      />
      <motion.div
        className="glass relative max-w-md rounded-2xl p-8"
        initial={{ opacity: 0, scale: 0.94, y: 12, filter: 'blur(8px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="eyebrow">Floor {floor}</p>
        <h1 className="mt-2 font-display text-3xl">Floor plan view</h1>
        <p className="mt-3 text-sm text-mist-300">The interactive floor plan for this floor arrives in Step 2.</p>
        <button
          onClick={() => navigate('/', { state: Number.isFinite(n) ? { fromFloor: n } : null })}
          className="mt-6 inline-block text-sm text-brass-400 hover:text-brass-300"
        >
          ← Back to the tower
        </button>
      </motion.div>
    </div>
  );
}
