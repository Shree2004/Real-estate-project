import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatArea, formatINR, type Project, type UnitType } from '@re/shared';

type Panel = 'residences' | 'location' | 'amenities' | 'visit' | 'menu';
const LINKS: { label: string; panel: Panel | null }[] = [
  { label: 'The Tower', panel: null },
  { label: 'Residences', panel: 'residences' },
  { label: 'Location', panel: 'location' },
  { label: 'Amenities', panel: 'amenities' },
];

/** Header floating over the photo: wordmark, glass link pill, and the main call to action. Each link opens a panel over the tower. */
export function NavBar({ project }: { project: Project }) {
  const [open, setOpen] = useState<Panel | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const active = open === 'menu' || open === 'visit' ? null : open;

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-50 flex items-center justify-between gap-3 p-4 md:p-6 lg:px-8">
        <a href="/" className="pointer-events-auto flex min-w-0 items-center gap-3">
          <span className="glass grid size-10 shrink-0 place-items-center rounded-xl md:size-11">
            <span className="pl-[0.08em] font-display text-[14px] tracking-[0.08em] text-brass-300">{project.branding.monogram}</span>
          </span>
          <span className="leading-none">
            <span className="block font-display text-[15px] tracking-[0.2em] whitespace-nowrap text-white uppercase md:text-[18px]">
              {project.branding.wordmark}
            </span>
            <span className="mt-1.5 block text-[9.5px] tracking-[0.3em] whitespace-nowrap text-white/70 uppercase">
              {project.name} · {project.city}
            </span>
          </span>
        </a>

        <nav className="glass pointer-events-auto hidden items-center gap-1 rounded-full p-1 lg:flex">
          {LINKS.map((l) => (
            <button
              key={l.label}
              type="button"
              onClick={() => setOpen(l.panel === open ? null : l.panel)}
              aria-pressed={l.panel === active}
              className={`rounded-full px-5 py-2.5 text-[11px] font-semibold tracking-[0.18em] uppercase transition-colors ${
                l.panel === active ? 'bg-white/14 text-white' : 'text-white/70 hover:text-white'
              }`}
            >
              {l.label}
            </button>
          ))}
        </nav>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(open === 'visit' ? null : 'visit')}
            className="hidden h-11 items-center rounded-full bg-brass-400 px-6 text-[11px] font-bold tracking-[0.18em] whitespace-nowrap text-ink-950 uppercase shadow-[0_10px_30px_-12px_rgba(0,0,0,.5)] transition-colors hover:bg-brass-300 sm:flex"
          >
            Book a visit
          </button>
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Menu'}
            aria-expanded={open !== null}
            onClick={() => setOpen(open ? null : 'menu')}
            className="glass relative grid size-10 place-items-center rounded-full lg:hidden"
          >
            <span className={`absolute h-px w-4 bg-white transition-transform duration-300 ${open ? 'rotate-45' : '-translate-y-[5px]'}`} />
            <span className={`absolute h-px w-4 bg-white transition-opacity duration-200 ${open ? 'opacity-0' : ''}`} />
            <span className={`absolute h-px w-4 bg-white transition-transform duration-300 ${open ? '-rotate-45' : 'translate-y-[5px]'}`} />
          </button>
        </div>
      </header>

      <AnimatePresence>
        {open && (
          <>
            {/* Clicking the photo around the panel closes it. */}
            <motion.button
              key="scrim"
              type="button"
              aria-label="Close"
              tabIndex={-1}
              onClick={() => setOpen(null)}
              className="pointer-events-auto absolute inset-0 z-40 cursor-default bg-ink-950/25"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
            />
            <motion.aside
              key={open}
              role="dialog"
              aria-label={open === 'menu' ? 'Menu' : open === 'visit' ? 'Book a visit' : LINKS.find((l) => l.panel === open)?.label}
              className="glass-strong pointer-events-auto absolute inset-x-3 top-[76px] z-50 flex max-h-[calc(100%-92px)] flex-col overflow-hidden rounded-3xl text-white sm:inset-x-auto sm:right-6 sm:w-[400px] md:top-[92px] lg:right-8"
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              {open === 'menu' && <MenuPanel onPick={setOpen} />}
              {open === 'residences' && <ResidencesPanel project={project} onClose={() => setOpen(null)} onVisit={() => setOpen('visit')} />}
              {open === 'location' && <LocationPanel project={project} onClose={() => setOpen(null)} />}
              {open === 'amenities' && <AmenitiesPanel project={project} onClose={() => setOpen(null)} />}
              {open === 'visit' && <VisitPanel project={project} onClose={() => setOpen(null)} />}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

function Head({ kicker, title, onClose }: { kicker: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
      <div>
        <div className="text-[10px] font-semibold tracking-[0.28em] text-brass-300 uppercase">{kicker}</div>
        <h2 className="mt-2 font-display text-[24px] leading-tight">{title}</h2>
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-white/8 text-white/80 transition-colors hover:bg-white/14 hover:text-white"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}

const Body = ({ children }: { children: ReactNode }) => <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>;
const Note = ({ children }: { children: ReactNode }) => <p className="mt-5 text-[10.5px] leading-relaxed text-white/40">{children}</p>;

function MenuPanel({ onPick }: { onPick: (p: Panel | null) => void }) {
  return (
    <div className="p-3">
      {LINKS.map((l) => (
        <button
          key={l.label}
          type="button"
          onClick={() => onPick(l.panel)}
          className="flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[12px] font-semibold tracking-[0.18em] text-white/85 uppercase transition-colors hover:bg-white/8 hover:text-white"
        >
          {l.label}
          <span className="text-white/35">›</span>
        </button>
      ))}
      <button
        type="button"
        onClick={() => onPick('visit')}
        className="mt-2 flex h-12 w-full items-center justify-center rounded-2xl bg-brass-400 text-[11px] font-bold tracking-[0.18em] text-ink-950 uppercase transition-colors hover:bg-brass-300"
      >
        Book a visit
      </button>
    </div>
  );
}

/** A small outline of the home's rooms, from its traced layout. */
function PlanThumb({ type }: { type: UnitType }) {
  const l = type.layout;
  if (!l) return null;
  const rooms = [...l.rooms, ...l.outdoor];
  const xs = rooms.flatMap((r) => r.outline.map((p) => p[0]));
  const ys = rooms.flatMap((r) => r.outline.map((p) => p[1]));
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  return (
    <svg viewBox={`${x0 - 1} ${y0 - 1} ${w + 2} ${h + 2}`} className="h-full w-full" aria-hidden>
      {rooms.map((r) => (
        <polygon
          key={r.name}
          points={r.outline.map((p) => p.join(',')).join(' ')}
          fill={r.kind === 'outdoor' ? 'rgba(196,163,116,.14)' : 'rgba(255,255,255,.05)'}
          stroke="rgba(255,255,255,.5)"
          strokeWidth={0.35}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

function ResidencesPanel({ project, onClose, onVisit }: { project: Project; onClose: () => void; onVisit: () => void }) {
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
    <>
      <Head kicker="Residences" title={`Homes at ${project.name}`} onClose={onClose} />
      <Body>
        <div className="space-y-3">
          {rows.map(({ type, total, open }) => (
            <div key={type.id} className="rounded-2xl border border-white/8 bg-white/[0.04] p-4">
              <div className="flex gap-4">
                <div className="size-[84px] shrink-0 rounded-xl bg-ink-950/40 p-2">
                  <PlanThumb type={type} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-[20px]">{type.name}</span>
                    {open[0] && <span className="text-[12px] text-white/60">from <span className="font-semibold text-white">{formatINR(open[0].price)}</span></span>}
                  </div>
                  <div className="mt-1 text-[12px] text-white/60">
                    {formatArea(type.carpetArea)} carpet · {type.beds} bed · {type.baths} bath
                  </div>
                  <div className="mt-1 text-[12px] text-white/60">
                    <span className="text-emerald-300">{open.length}</span> of {total} homes available
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={!open[0]}
                onClick={() => open[0] && show(open[0].id, open[0].towerId)}
                className="mt-3.5 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:bg-white/16 disabled:opacity-40"
              >
                See this home in 3D <span aria-hidden>→</span>
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={onVisit}
          className="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-brass-400 text-[11px] font-bold tracking-[0.18em] text-ink-950 uppercase transition-colors hover:bg-brass-300"
        >
          Book a visit
        </button>
        <Note>Prices and availability are sample data. Hover a floor on the tower to see its homes.</Note>
      </Body>
    </>
  );
}

function LocationPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const loc = project.location;
  return (
    <>
      <Head kicker="Location" title={project.city} onClose={onClose} />
      <Body>
        {loc ? (
          <>
            <p className="text-[13px] leading-relaxed text-white/75">{loc.address}</p>
            <ul className="mt-4 divide-y divide-white/8 rounded-2xl border border-white/8 bg-white/[0.04]">
              {loc.nearby.map((n) => (
                <li key={n.name} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] text-white">{n.name}</span>
                    <span className="block text-[10px] tracking-[0.2em] text-white/45 uppercase">{n.kind}</span>
                  </span>
                  <span className="shrink-0 text-[13px] text-white/80 tabular-nums">
                    {n.minutes} <span className="text-white/45">min</span>
                  </span>
                </li>
              ))}
            </ul>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.address)}`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:bg-white/16"
            >
              Open in Google Maps <span aria-hidden>↗</span>
            </a>
            <Note>Sample address and typical drive times, for the demo.</Note>
          </>
        ) : (
          <p className="text-[13px] text-white/60">Location details coming soon.</p>
        )}
      </Body>
    </>
  );
}

function AmenitiesPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  return (
    <>
      <Head kicker="Amenities" title="Life at the estate" onClose={onClose} />
      <Body>
        <div className="grid grid-cols-2 gap-3">
          {(project.amenities ?? []).map((g) => (
            <div key={g.group} className="rounded-2xl border border-white/8 bg-white/[0.04] p-4">
              <div className="text-[10px] font-semibold tracking-[0.24em] text-brass-300 uppercase">{g.group}</div>
              <ul className="mt-2.5 space-y-1.5">
                {g.items.map((i) => (
                  <li key={i} className="text-[12.5px] leading-snug text-white/80">
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <Note>Sample amenities, for the demo.</Note>
      </Body>
    </>
  );
}

const field =
  'mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-ink-950/40 px-3.5 text-[13px] text-white placeholder:text-white/30 outline-none transition-colors focus:border-brass-300/60';

function VisitPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const [sent, setSent] = useState<{ name: string; phone: string } | null>(null);
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    // Leads are saved once the backend exists; the demo only confirms.
    setSent({ name: String(f.get('name')).trim(), phone: String(f.get('phone')).trim() });
  };
  const wa = project.contact.whatsapp.replace(/\D/g, '');
  return (
    <>
      <Head kicker="Book a visit" title={sent ? 'Thank you' : 'See the sample flat'} onClose={onClose} />
      <Body>
        {sent ? (
          <p className="text-[13.5px] leading-relaxed text-white/75">
            Thanks, {sent.name.split(' ')[0]}. Our team will call you on {sent.phone} to fix a time for your visit to {project.name}.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-3.5">
            <label className="block text-[11px] tracking-[0.14em] text-white/55 uppercase">
              Name
              <input name="name" required autoComplete="name" placeholder="Your name" className={field} />
            </label>
            <label className="block text-[11px] tracking-[0.14em] text-white/55 uppercase">
              Phone
              <input name="phone" required type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9+ ]{10,15}" placeholder="+91 98xxx xxxxx" className={field} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11px] tracking-[0.14em] text-white/55 uppercase">
                Home
                <select name="home" className={field} defaultValue="any">
                  <option value="any">Any</option>
                  {project.unitTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[11px] tracking-[0.14em] text-white/55 uppercase">
                Day
                <input name="day" type="date" min={tomorrow} defaultValue={tomorrow} className={`${field} [color-scheme:dark]`} />
              </label>
            </div>
            <button
              type="submit"
              className="mt-1 flex h-12 w-full items-center justify-center rounded-xl bg-brass-400 text-[11px] font-bold tracking-[0.18em] text-ink-950 uppercase transition-colors hover:bg-brass-300"
            >
              Request a call back
            </button>
          </form>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <a href={`tel:${project.contact.phone.replace(/\s/g, '')}`} className="flex h-11 items-center justify-center rounded-xl bg-white/10 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:bg-white/16">
            Call
          </a>
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center rounded-xl bg-white/10 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:bg-white/16">
            WhatsApp
          </a>
        </div>
        <Note>Demo: requests are not saved yet; that comes with the backend.</Note>
      </Body>
    </>
  );
}
