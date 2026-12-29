import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { consentText, formatINR, typeOf, type Project, type Unit } from '@re/shared';
import { useProject, useSite } from '../data/useProject';
import { useVisit } from '../store/visit';
import { ACT, QUIET } from './controls';
import { IconButton } from './PageBar';

const EASE = [0.22, 1, 0.36, 1] as const;

const field =
  'mt-2 h-12 w-full rounded-[10px] border border-(--s-line) bg-(--s-raise) px-4 text-[16px] text-(--s-ink) placeholder:text-(--s-mute) transition-colors duration-150 hover:border-white/30 focus:border-(--s-accent)';
const label = 'block text-[14px] leading-5 text-(--s-ink2)';
const link = 'text-(--s-ink) underline underline-offset-2';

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
            className="fixed inset-0 z-[90] cursor-default bg-ink-950/45"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <motion.aside
            ref={sheet}
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Book a visit"
            className="sheet scroll-sheet fixed inset-0 z-[91] overflow-y-auto sm:inset-y-4 sm:right-4 sm:left-auto sm:w-[440px] sm:rounded-[20px]"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.32, ease: EASE }}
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
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // A copy of the site without its server can only show how the form works.
  const showOnly = useSite((s) => s.source === 'none');
  // Tomorrow on the visitor's own calendar (toISOString would give the UTC date, a day early before 5:30 am in India).
  const t = new Date();
  t.setDate(t.getDate() + 1);
  const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const type = unit && typeOf(project, unit);
  const tower = unit && project.towers.find((t) => t.id === unit.towerId);
  const wa = project.contact.whatsapp.replace(/\D/g, '');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const v = { name: String(f.get('name')).trim(), phone: String(f.get('phone')).trim(), day: String(f.get('day')) };
    if (showOnly) return setSent(v);
    setBusy(true);
    setProblem('');
    try {
      const r = await fetch('/api/public/enquiries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...v, consent: f.get('consent') === 'on', website: f.get('website'), unitId: unit?.id, page: window.location.pathname }),
        signal: AbortSignal.timeout(15_000),
      });
      const says = r.headers.get('content-type')?.includes('json') ? ((await r.json()) as { ok?: boolean; error?: string }) : {};
      // Only say thank you once it has really been kept.
      if (r.ok && says.ok) return setSent(v);
      setProblem(r.status < 500 && says.error ? says.error : 'We couldn’t send this just now. Please try again, or call or WhatsApp us below');
    } catch {
      setProblem('We couldn’t send this just now. Please try again, or call or WhatsApp us below');
    } finally {
      setBusy(false);
    }
  };
  const when = (s: NonNullable<typeof sent>) => {
    const d = new Date(`${s.day}T12:00:00`);
    return Number.isNaN(d.getTime()) ? s.day : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  };

  return (
    <div className="px-6 pt-5 pb-7 sm:px-8">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-[28px] leading-9">{sent ? 'Thank you' : 'Book a visit'}</h2>
        <span className="-mr-3">
          <IconButton sign="close" label="Close" onClick={onClose} />
        </span>
      </div>

      {unit && type && tower ? (
        <div className="mt-4 flex items-baseline justify-between gap-4 border-y border-(--s-line) py-3.5">
          <span>
            <span className="block text-[15px] leading-5 font-medium">Home {unit.id}</span>
            <span className="block text-[13px] leading-5 text-(--s-ink2)">
              {type.name}, {tower.name}, floor {unit.floorNumber}
            </span>
          </span>
          {unit.status !== 'sold' && <span className="text-[15px] tabular-nums">{formatINR(unit.price)}</span>}
        </div>
      ) : (
        !sent && <p className="mt-1 text-[15px] leading-6 text-(--s-ink2)">See the sample flat at {project.name}</p>
      )}

      {sent ? (
        <>
          <p className="mt-5 text-[16px] leading-7">
            Thanks, {sent.name.split(' ')[0]}.{' '}
            {showOnly
              ? 'On the real site our team would now call you to confirm the visit. This is a demo, so nothing was sent and nobody will call.'
              : `Our team will call you on ${sent.phone} to confirm your visit to ${unit ? `home ${unit.id} at ` : ''}${project.name} on ${when(sent)}.`}
          </p>
          <button type="button" onClick={onClose} className={`${ACT} mt-6 h-12 w-full`}>
            Done
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className={label}>
            Name
            <input name="name" required autoFocus autoComplete="name" pattern=".*\S.*" title="Please enter your name" className={field} />
          </label>
          <label className={label}>
            Phone
            <input name="phone" required type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9+ ]{10,15}" title="10 digits, with or without +91" placeholder="+91 98xxx xxxxx" className={field} />
          </label>
          <label className={label}>
            Day
            <input name="day" type="date" required min={tomorrow} defaultValue={tomorrow} className={`${field} [color-scheme:dark]`} />
          </label>
          {/* Consent to be contacted (DPDP Act 2023), including over DND (TRAI): asked for, never pre-ticked. */}
          <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-5 text-(--s-ink2)">
            <input name="consent" type="checkbox" required className="mt-0.5 size-4 shrink-0 accent-[#e3b873] [color-scheme:dark]" />
            <span>
              {consentText({ name: project.name, wordmark: project.branding.wordmark }).replace(/privacy notice$/, '')}
              <Link to="/legal#privacy" onClick={onClose} className={link}>
                privacy notice
              </Link>
            </span>
          </label>
          {/* For programs that fill in every field they find: out of sight, and out of the way of the keyboard. */}
          <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-px w-px opacity-0" />
          {problem && (
            <p role="alert" className="text-[14px] leading-5 text-[#ffb4a5]">
              {problem}
            </p>
          )}
          <button type="submit" disabled={busy} className={`${ACT} h-12 w-full disabled:opacity-60`}>
            {busy ? 'Sending' : 'Request a call back'}
          </button>
        </form>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3">
        <a href={`tel:${project.contact.phone.replace(/\s/g, '')}`} className={`${QUIET} h-12 bg-(--s-raise) hover:bg-(--s-pick)`}>
          Call
        </a>
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={`${QUIET} h-12 bg-(--s-raise) hover:bg-(--s-pick)`}>
          WhatsApp
        </a>
      </div>
      <p className="mt-5 text-[13px] leading-5 text-(--s-mute)">
        {showOnly ? 'This is a demo: nothing you enter here is sent or saved. ' : ''}You can withdraw your consent at any time, as the{' '}
        <Link to="/legal#privacy" onClick={onClose} className={link}>
          privacy notice
        </Link>{' '}
        explains.
      </p>
    </div>
  );
}
