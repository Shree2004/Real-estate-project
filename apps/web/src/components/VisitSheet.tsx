import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatINR, type Project, type Unit } from '@re/shared';
import { useProject } from '../data/useProject';
import { useVisit } from '../store/visit';
import { Body, Head, Note } from './panel';

const EASE = [0.22, 1, 0.36, 1] as const;

const field =
  'mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-ink-950/40 px-3.5 text-[13px] text-white placeholder:text-white/30 outline-none transition-colors focus:border-brass-300/60';
const label = 'block text-[11px] tracking-[0.14em] text-white/55 uppercase';

/** Book a visit: a panel from the right, over any page. Opened with useVisit().show(). */
export function VisitSheet() {
  const project = useProject();
  const { open, unitId, hide } = useVisit();
  const unit = unitId ? project.units.find((u) => u.id === unitId) : undefined;

  const sheet = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    // Back to the button that opened it, once it closes.
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return hide();
      if (e.key !== 'Tab' || !sheet.current) return;
      // Keep the keyboard inside the panel while it is open.
      const all = [...sheet.current.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea')].filter((x) => !x.hasAttribute('disabled'));
      if (!all.length) return;
      const first = all[0];
      const last = all[all.length - 1];
      const inside = sheet.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, hide]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="scrim"
            type="button"
            aria-label="Close"
            tabIndex={-1}
            onClick={hide}
            className="fixed inset-0 z-[90] cursor-default bg-ink-950/45 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          />
          <motion.aside
            ref={sheet}
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Book a visit"
            className="glass-strong fixed inset-y-0 right-0 z-[91] flex w-full flex-col text-white shadow-[-30px_0_60px_-30px_rgba(0,0,0,.8)] sm:w-[420px] sm:rounded-l-3xl"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            {/* A fresh form each time it opens. */}
            <VisitForm key={unitId ?? 'any'} project={project} unit={unit} onClose={hide} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function VisitForm({ project, unit, onClose }: { project: Project; unit?: Unit; onClose: () => void }) {
  const [sent, setSent] = useState<{ name: string; phone: string; day: string } | null>(null);
  // Tomorrow on the visitor's own calendar (toISOString would give the UTC date, a day early before 5:30 am in India).
  const t = new Date();
  t.setDate(t.getDate() + 1);
  const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const type = unit && project.unitTypes.find((t) => t.id === unit.unitTypeId);
  const tower = unit && project.towers.find((t) => t.id === unit.towerId);
  const wa = project.contact.whatsapp.replace(/\D/g, '');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    // Leads are saved once the backend exists; the demo only confirms.
    setSent({
      name: String(f.get('name')).trim(),
      phone: String(f.get('phone')).trim(),
      day: String(f.get('day')),
    });
  };
  const when = (s: NonNullable<typeof sent>) => {
    const d = new Date(`${s.day}T12:00:00`);
    return Number.isNaN(d.getTime()) ? s.day : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  };

  return (
    <>
      <Head kicker="Book a visit" title={sent ? 'Thank you' : 'See the sample flat'} onClose={onClose} />
      <Body>
        {unit && type && tower && (
          <div className="mb-5 flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/[0.05] p-3.5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brass-400/15 font-display text-[15px] text-brass-300">{unit.slotCode}</span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[14px] font-semibold">
                Home {unit.id} · {type.name}
              </span>
              <span className="mt-1 block truncate text-[11.5px] text-white/55">
                {tower.name} · Floor {unit.floorNumber}
                {unit.status !== 'sold' && <> · {formatINR(unit.price)}</>}
              </span>
            </span>
          </div>
        )}

        {sent ? (
          <div className="space-y-4">
            <p className="text-[13.5px] leading-relaxed text-white/75">
              Thanks, {sent.name.split(' ')[0]}. Our team will call you on {sent.phone} to confirm your visit to {unit ? `home ${unit.id} at ` : ''}
              {project.name} on {when(sent)}.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-white/10 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:bg-white/16"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3.5">
            <label className={label}>
              Name
              <input name="name" required autoFocus autoComplete="name" pattern=".*\S.*" title="Please enter your name" placeholder="Your name" className={field} />
            </label>
            <label className={label}>
              Phone
              <input name="phone" required type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9+ ]{10,15}" placeholder="+91 98xxx xxxxx" className={field} />
            </label>
            <label className={label}>
              Day
              <input name="day" type="date" required min={tomorrow} defaultValue={tomorrow} className={`${field} [color-scheme:dark]`} />
            </label>
            {/* Consent to be contacted (DPDP Act 2023), including over DND (TRAI): asked for, never pre-ticked. */}
            <label className="!mt-4 flex cursor-pointer items-start gap-3 text-[11.5px] leading-relaxed text-white/65">
              <input name="consent" type="checkbox" required className="mt-0.5 size-4 shrink-0 accent-[#e3b873]" />
              <span>
                I agree that {project.branding.wordmark} may call, text or WhatsApp me about my visit and {project.name}, even if my number is on the DND register. I have
                read the{' '}
                <Link to="/legal#privacy" onClick={onClose} className="text-brass-300 underline underline-offset-2">
                  privacy notice
                </Link>
                .
              </span>
            </label>
            <button
              type="submit"
              className="!mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-brass-400 text-[11px] font-bold tracking-[0.18em] text-ink-950 uppercase transition-colors hover:bg-brass-300"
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
        <Note>
          {project.demo ? 'Demo: nothing you enter here is sent or saved. ' : ''}You can withdraw your consent at any time; see the{' '}
          <Link to="/legal#privacy" onClick={onClose} className="underline underline-offset-2">
            privacy notice
          </Link>
          .
        </Note>
      </Body>
    </>
  );
}
