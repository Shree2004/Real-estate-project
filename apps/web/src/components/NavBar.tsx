import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Terrain } from '@lucasmarkes/hairline/react';
import { formatArea, formatINR, type Project, type UnitType } from '@re/shared';
import { useVisit } from '../store/visit';

type Panel = 'residences' | 'location' | 'amenities' | 'menu';
const LINKS: { label: string; panel: Exclude<Panel, 'menu'> }[] = [
  { label: 'Residences', panel: 'residences' },
  { label: 'Location', panel: 'location' },
  { label: 'Amenities', panel: 'amenities' },
];
const EASE = [0.22, 1, 0.36, 1] as const;

/** The links over the picture, each opening a sheet from the right, and the way to book a visit. */
export function NavBar({ project }: { project: Project }) {
  const [open, setOpen] = useState<Panel | null>(null);
  const showVisit = useVisit((s) => s.show);
  const close = () => setOpen(null);
  const visit = () => {
    close();
    showVisit();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-20 items-center justify-between gap-4 px-5 lg:top-4 lg:h-auto lg:justify-end lg:px-4">
        <a href="/" className="pointer-events-auto text-white lg:hidden">
          <span className="block font-display text-[18px] leading-6">{project.branding.wordmark}</span>
          <span className="block text-[13px] leading-4 text-white/85">
            {project.name}, {project.city}
          </span>
        </a>

        <nav className={`sheet pointer-events-auto hidden items-center gap-1 rounded-[16px] p-2 transition-opacity duration-200 lg:flex ${open ? 'opacity-0' : ''}`}>
          {LINKS.map((l) => (
            <button
              key={l.panel}
              type="button"
              onClick={() => setOpen(l.panel === open ? null : l.panel)}
              aria-expanded={l.panel === open}
              className="h-10 rounded-[10px] px-4 text-[15px] font-medium transition-colors duration-150 hover:bg-(--s-raise)"
            >
              {l.label}
            </button>
          ))}
          <button type="button" onClick={visit} className="ml-1 h-10 rounded-[10px] bg-(--s-act) px-5 text-[15px] font-medium text-(--s-bg) transition-[background-color,transform] duration-150 hover:bg-(--s-accent) active:scale-[0.98]">
            Book a visit
          </button>
        </nav>

        <button type="button" onClick={() => setOpen('menu')} aria-expanded={open === 'menu'} className="sheet pointer-events-auto h-10 rounded-[10px] px-4 text-[15px] font-medium lg:hidden">
          Menu
        </button>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div key="shade" className="pointer-events-auto absolute inset-0 z-40" onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <div className="absolute inset-0 bg-ink-950/45" />
          </motion.div>
        )}
        {open && (
          <motion.aside
            key="sheet"
            role="dialog"
            aria-label={open === 'menu' ? 'Menu' : LINKS.find((l) => l.panel === open)?.label}
            className="sheet pointer-events-auto absolute inset-0 z-50 scroll-sheet flex flex-col overflow-y-auto sm:inset-y-4 sm:right-4 sm:left-auto sm:w-[440px] sm:rounded-[20px]"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.32, ease: EASE }}
          >
            {open === 'menu' && (
              <Sheet title="Menu" onClose={close}>
                <ul className="border-t border-(--s-line)">
                  {LINKS.map((l) => (
                    <li key={l.panel}>
                      <button type="button" onClick={() => setOpen(l.panel)} className="h-14 w-full border-b border-(--s-line) text-left text-[17px]">
                        {l.label}
                      </button>
                    </li>
                  ))}
                </ul>
                <Action onClick={visit}>Book a visit</Action>
              </Sheet>
            )}
            {open === 'residences' && <Residences project={project} onClose={close} onVisit={visit} />}
            {open === 'location' && <Location project={project} onClose={close} />}
            {open === 'amenities' && <Amenities project={project} onClose={close} />}
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="flex-1 px-6 pt-5 pb-8 sm:px-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="font-display text-[28px] leading-9">{title}</h2>
        <button type="button" onClick={onClose} className="-mr-3 h-10 rounded-[10px] px-3 text-[15px] text-(--s-ink2) transition-colors duration-150 hover:bg-(--s-raise) hover:text-(--s-ink)">
          Close
        </button>
      </div>
      {children}
    </div>
  );
}

const Action = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="mt-8 flex h-12 w-full items-center justify-center rounded-[10px] bg-(--s-act) text-[15px] font-medium text-(--s-bg) transition-[background-color,transform] duration-150 hover:bg-(--s-accent) active:scale-[0.98]">
    {children}
  </button>
);
const Small = ({ children }: { children: ReactNode }) => <p className="mt-6 text-[13px] leading-5 text-(--s-mute)">{children}</p>;

/** The home's plan in outline, from its own layout. */
function PlanThumb({ type }: { type: UnitType }) {
  const l = type.layout;
  if (!l) return null;
  const rooms = [...l.rooms, ...l.outdoor];
  const xs = rooms.flatMap((r) => r.outline.map((p) => p[0]));
  const ys = rooms.flatMap((r) => r.outline.map((p) => p[1]));
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  return (
    <svg viewBox={`${x0 - 0.5} ${y0 - 0.5} ${w + 1} ${h + 1}`} className="w-full" aria-hidden>
      {rooms.map((r) => (
        <polygon key={r.name} points={r.outline.map((p) => p.join(',')).join(' ')} fill={r.kind === 'outdoor' ? 'var(--s-raise)' : 'none'} stroke="var(--s-ink2)" strokeWidth={0.22} strokeLinejoin="round" />
      ))}
    </svg>
  );
}

function Residences({ project, onClose, onVisit }: { project: Project; onClose: () => void; onVisit: () => void }) {
  const navigate = useNavigate();
  const rows = useMemo(
    () =>
      project.unitTypes.map((type) => {
        const all = project.units.filter((u) => u.unitTypeId === type.id);
        const open = all.filter((u) => u.status === 'available').sort((a, b) => a.price - b.price);
        return { type, total: all.length, open };
      }),
    [project],
  );
  const show = (unitId: string, towerId: string) => {
    const view = project.views?.findIndex((v) => v.towerId === towerId) ?? -1;
    navigate(`/unit/${unitId}?tower=${towerId}${view >= 0 ? `&view=${view}` : ''}`);
  };
  return (
    <Sheet title="Residences" onClose={onClose}>
      {rows.map(({ type, total, open }) => (
        <section key={type.id} className="border-t border-(--s-line) py-6 first:border-0 first:pt-0">
          <div className="mx-auto w-[260px]">
            <PlanThumb type={type} />
          </div>
          <div className="mt-6 flex items-baseline justify-between gap-3">
            <h3 className="font-display text-[22px] leading-7">{type.name}</h3>
            <span className="text-[16px] tabular-nums">{open[0] ? `from ${formatINR(open[0].price)}` : 'Sold out'}</span>
          </div>
          <p className="mt-1 text-[14px] leading-5 text-(--s-ink2)">
            {formatArea(type.carpetArea)} carpet, {type.beds} bedrooms, {type.baths} bathrooms
          </p>
          <p className="text-[14px] leading-5 text-(--s-ink2) tabular-nums">
            {open.length} of {total} open
          </p>
          <button
            type="button"
            disabled={!open[0]}
            onClick={() => open[0] && show(open[0].id, open[0].towerId)}
            className="mt-4 h-11 w-full rounded-[10px] bg-(--s-raise) text-[15px] font-medium transition-[background-color,color] duration-150 hover:bg-(--s-pick) disabled:opacity-50"
          >
            See this home in 3D
          </button>
        </section>
      ))}
      <Action onClick={onVisit}>Book a visit</Action>
      <Small>Prices and availability are sample data.</Small>
    </Sheet>
  );
}

function Location({ project, onClose }: { project: Project; onClose: () => void }) {
  const loc = project.location;
  return (
    <Sheet title="Location" onClose={onClose}>
      <Terrain className="sheet-figure mx-auto -mt-4 mb-2 w-[280px]" label="City blocks rising around the pointer" />
      {loc ? (
        <>
          <p className="text-[16px] leading-6 text-(--s-ink2)">{loc.address}</p>
          <ul className="mt-6 border-t border-(--s-line)">
            {loc.nearby.map((n) => (
              <li key={n.name} className="flex items-baseline justify-between gap-4 border-b border-(--s-line) py-3">
                <span className="min-w-0">
                  <span className="block text-[15px] leading-6">{n.name}</span>
                  <span className="block text-[13px] leading-4 text-(--s-mute)">{n.kind}</span>
                </span>
                <span className="shrink-0 text-[15px] tabular-nums">{n.minutes} min</span>
              </li>
            ))}
          </ul>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.address)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-6 flex h-11 w-full items-center justify-center rounded-[10px] bg-(--s-raise) text-[15px] font-medium transition-[background-color,color] duration-150 hover:bg-(--s-pick)"
          >
            Open in Google Maps
          </a>
          <Small>Sample address and typical drive times, for the demo.</Small>
        </>
      ) : (
        <p className="text-[15px] text-(--s-ink2)">Location details to follow.</p>
      )}
    </Sheet>
  );
}

function Amenities({ project, onClose }: { project: Project; onClose: () => void }) {
  return (
    <Sheet title="Amenities" onClose={onClose}>
      {(project.amenities ?? []).map((g) => (
        <section key={g.group} className="grid grid-cols-[112px_1fr] gap-4 border-t border-(--s-line) py-4">
          <h3 className="text-[15px] leading-6 font-medium">{g.group}</h3>
          <ul>
            {g.items.map((i) => (
              <li key={i} className="text-[15px] leading-6 text-(--s-ink2)">
                {i}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Small>Sample amenities, for the demo.</Small>
    </Sheet>
  );
}
