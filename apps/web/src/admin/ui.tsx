import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { UnitStatus } from '@re/shared';
import { count, feet, readFeet, readRupees, rupees, STATUS, type Tone } from './format';

const EASE = [0.22, 1, 0.36, 1] as const;

// ---------------------------------------------------------------- signs, on an 18-unit square like the site's

const ICON = {
  dashboard: 'M3 3h5v6H3zM10 3h5v3.500h-5zM10 9h5v6h-5zM3 11.500h5V15H3z',
  homes: 'M4 15.500V2.500h6.500v13M10.500 6.500H14v9M2.500 15.500h13M6.200 5.500h2M6.200 8.500h2M6.200 11.500h2',
  enquiries: 'M2.500 4h13v9h-7L5 15.500V13H2.500z',
  types: 'M2.500 2.500h13v13h-13zM2.500 9h6V2.500M8.500 9v2.500M8.500 15.500V14M11.500 9h4',
  settings: 'M2.500 5h7M13.500 5h2M2.500 13h2M8.500 13h7M11.500 3v4M6.500 11v4',
  people: 'M6.500 8.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM2 15c.3-2.500 2-4 4.500-4s4.200 1.500 4.500 4M11.500 3.700a2.500 2.500 0 0 1 0 4.600M13 11.300c1.700.5 2.700 1.800 3 3.700',
  log: 'M9 5v4l2.700 1.600M3 9a6 6 0 1 0 2-4.500L3 6.200M3 2.800v3.400h3.400',
  out: 'M7 3H3.500v12H7M7.500 9h7.500M12 6l3 3-3 3',
  site: 'M7.500 4H3.500v10.500H14v-4M10 3h5v5M15 3 8.500 9.500',
  search: 'M8 13A5 5 0 1 0 8 3a5 5 0 0 0 0 10zM11.700 11.700 15 15',
  plus: 'M9 3.500v11M3.500 9h11',
  check: 'M3.500 9.500 7 13l7.500-8',
  close: 'M5 5l8 8M13 5l-8 8',
  left: 'M11 4.500 6.500 9l4.500 4.500',
  right: 'M7 4.500 11.500 9 7 13.500',
  up: 'M4.500 11 9 6.500l4.500 4.500',
  down: 'M4.500 7 9 11.500 13.500 7',
  phone: 'M5.800 2.800 3.500 4c-.3 5.500 4.900 10.700 10.500 10.500l1.200-2.300-3-2-1.700 1.300C8.900 10.700 7.300 9.100 6.500 7.500l1.300-1.700z',
  chat: 'M3 15l.9-3A6 6 0 1 1 6.200 14.200z',
  copy: 'M6.500 6.500h8v8h-8zM11.500 6.500v-3h-8v8h3',
  save: 'M9 2.500v8.500M5.500 7.800 9 11.300l3.500-3.500M3 14.500h12',
  load: 'M9 11.500V3M5.500 6.200 9 2.700l3.500 3.500M3 14.500h12',
  menu: 'M3 5h12M3 9h12M3 13h12',
  key: 'M6.200 15a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400zM8.500 9.500 14.500 3.500M11.500 6.500l2 2',
  clock: 'M9 15.500a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM9 5.500V9l2.300 1.500',
  go: 'M5.500 12.500l7-7M6.500 5.500h6v6',
  edit: 'M10.800 4.200 13.800 7.200 6.800 14.200 3.200 14.800 3.800 11.200zM9.500 15h5',
  side: 'M2.800 3.500h12.400v11H2.800zM7 3.500v11',
};
export type IconName = keyof typeof ICON;
export const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 18 18" className={`size-[18px] shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={ICON[name]} />
  </svg>
);

// ---------------------------------------------------------------- buttons

const BUTTON =
  'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] border px-4 text-[14px] font-medium whitespace-nowrap transition-[background-color,border-color,transform,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45';
const KIND = {
  act: 'border-(--s-act) bg-(--s-act) text-white shadow-[0_1px_2px_rgb(16_24_40/0.18)] hover:bg-[#34373d]',
  plain: 'border-(--s-line) bg-white shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-[#d3d8de] hover:bg-[#f8f9fa]',
  bare: 'border-transparent text-(--s-ink2) hover:bg-(--s-raise) hover:text-(--s-ink)',
  bad: 'border-(--s-bad) bg-(--s-bad) text-white hover:bg-[#961c13]',
};
export function Button({ kind = 'plain', icon, busy, children, className = '', ...rest }: { kind?: keyof typeof KIND; icon?: IconName; busy?: boolean } & ComponentProps<'button'>) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={`${BUTTON} ${KIND[kind]} ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
export const linkButton = (kind: keyof typeof KIND = 'plain') => `${BUTTON} ${KIND[kind]}`;
/** The one at the end of a table's row. */
export const rowButton = `${BUTTON} ${KIND.plain} !h-8 !rounded-[10px] !px-3`;
export const IconAct = ({ icon, label, className = '', ...rest }: { icon: IconName; label: string } & ComponentProps<'button'>) => (
  <button type="button" aria-label={label} title={label} {...rest} className={`grid size-10 shrink-0 cursor-pointer place-items-center rounded-[10px] text-(--s-ink2) transition-colors duration-150 hover:bg-(--s-raise) hover:text-(--s-ink) disabled:pointer-events-none disabled:opacity-35 ${className}`}>
    <Icon name={icon} />
  </button>
);

// ---------------------------------------------------------------- surfaces and words

export const Card = ({ className = '', ...rest }: ComponentProps<'section'>) => <section {...rest} className={`desk-card rounded-[18px] ${className}`} />;
export const H2 = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4">
    <h2 className="text-[16px] leading-6 font-semibold">{children}</h2>
    {note !== undefined && <span className="text-[13px] leading-5 text-(--s-mute) tabular-nums">{note}</span>}
  </div>
);
/** One page: its name, what can be done, and the rest. A full one is as high as the window, and its table scrolls inside it. */
export function Page({ title, note, before, actions, full = false, children }: { title: ReactNode; note?: ReactNode; before?: ReactNode; actions?: ReactNode; full?: boolean; children: ReactNode }) {
  return (
    <motion.div className={`mx-auto w-full max-w-[1560px] px-4 pt-6 md:px-8 md:pt-7 ${full ? 'pb-20 md:flex md:h-dvh md:min-h-[520px] md:flex-col md:pb-6' : 'pb-28'}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }}>
      <header className="mb-5 flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {before}
          <h1 className="text-[30px] leading-10 tracking-[-0.02em] tabular-nums">{title}</h1>
          {note && <p className="mt-0.5 text-[14px] leading-5 text-(--s-ink2) tabular-nums">{note}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </motion.div>
  );
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="px-6 py-14 text-center">
    <p className="text-[16px] leading-6 font-medium">{title}</p>
    {children && <p className="mx-auto mt-1 max-w-[46ch] text-[14px] leading-6 text-(--s-ink2)">{children}</p>}
  </div>
);
export const Wrong = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="text-[14px] leading-5 text-(--s-bad)">
      {children}
    </p>
  ) : null;

const TONE: Record<Tone, string> = {
  green: 'border-[#b4e8cf] bg-[#ecfbf4] text-[#0b7350]',
  amber: 'border-[#f5d9a6] bg-[#fff8ea] text-[#8f5208]',
  red: 'border-[#f6cdc7] bg-[#fef2f0] text-[#b42318]',
  blue: 'border-[#c3d9f7] bg-[#eff6ff] text-[#1f5fae]',
  violet: 'border-[#d8cdfb] bg-[#f5f2ff] text-[#5b3fc4]',
  grey: 'border-[#dfe3e8] bg-[#f5f6f8] text-[#535a64]',
};
/** A word in its colour. */
export const Tag = ({ tone, children, className = '' }: { tone: Tone; children: ReactNode; className?: string }) => (
  <span className={`inline-flex h-6 items-center gap-1 rounded-[7px] border px-2 text-[13px] whitespace-nowrap ${TONE[tone]} ${className}`}>{children}</span>
);
export const StatusTag = ({ status }: { status: UnitStatus }) => <Tag tone={STATUS[status].tone}>{STATUS[status].name}</Tag>;
/** A home's state as a dot, for beside its word or its number. */
export const Dot = ({ status }: { status: UnitStatus }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: STATUS[status].dot }} aria-hidden />;
export const StatusWord = ({ status }: { status: UnitStatus }) => (
  <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <Dot status={status} />
    {STATUS[status].name}
  </span>
);
/** A person's first letter, in a circle. */
export const Face = ({ name, tone, className = 'size-9' }: { name: string; tone?: Tone; className?: string }) => (
  <span className={`grid shrink-0 place-items-center rounded-full text-[13px] font-medium ${tone ? `border ${TONE[tone]}` : 'bg-(--s-pick)'} ${className}`} aria-hidden>
    {name.trim()[0]?.toUpperCase()}
  </span>
);

// ---------------------------------------------------------------- fields

const BOX =
  'w-full rounded-[10px] border border-[#d9dde3] bg-white px-3 text-[14px] text-(--s-ink) placeholder:text-(--s-mute) transition-[border-color,box-shadow] duration-150 hover:border-[#bcc3cc] focus:border-(--s-ink) focus:shadow-[0_0_0_3px_rgb(29_31_35/0.09)] focus:outline-none disabled:bg-[#f7f8f9] disabled:text-(--s-ink2) disabled:hover:border-[#d9dde3] aria-invalid:border-[#d92d20] aria-invalid:shadow-[0_0_0_3px_rgb(217_45_32/0.1)]';
export const INPUT = `${BOX} h-10`;

/** A label, what goes under it, and what is wrong with it. */
export function Field({ label, hint, wrong, changed, children, className = '' }: { label: string; hint?: ReactNode; wrong?: string; changed?: boolean; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 flex items-center gap-2 text-[13px] leading-5 font-medium text-(--s-ink2)">
        {label}
        {changed && <span className="size-1.5 rounded-full bg-(--s-accent)" title="Not saved yet" />}
      </label>
      {children(id)}
      {(wrong || hint) && <p className={`mt-1.5 text-[13px] leading-5 ${wrong ? 'text-(--s-bad)' : 'text-(--s-mute)'}`}>{wrong || hint}</p>}
    </div>
  );
}
export const Input = ({ className = '', ...rest }: ComponentProps<'input'>) => <input {...rest} className={`${INPUT} ${className}`} />;
export const TextArea = ({ className = '', ...rest }: ComponentProps<'textarea'>) => <textarea rows={3} {...rest} className={`${BOX} py-2.5 leading-6 ${className}`} />;
export const Select = ({ className = '', ...rest }: ComponentProps<'select'>) => <select {...rest} className={`${INPUT} desk-select cursor-pointer pr-8 ${className}`} />;
export const Check = ({ children, ...rest }: ComponentProps<'input'>) => (
  <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-5 text-(--s-ink2)">
    <input type="checkbox" {...rest} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-(--s-act)" />
    <span>{children}</span>
  </label>
);

/** Text that stands for a number: read as you type, written out properly when you leave it. */
function useRead<T>(value: T, show: (v: T) => string, read: (t: string) => T | undefined, onChange: (v: T) => void) {
  const [typed, setTyped] = useState<string | null>(null);
  const bad = typed !== null && read(typed) === undefined;
  return {
    bad,
    props: {
      value: typed ?? show(value),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        setTyped(e.target.value);
        const v = read(e.target.value);
        if (v !== undefined) onChange(v);
      },
      onBlur: () => !bad && setTyped(null),
      'aria-invalid': bad,
    },
  };
}

type Plain = Omit<ComponentProps<'input'>, 'value' | 'onChange'>;
/** A field whose text has to mean something: if it doesn't, what to write is said under it. */
const Told = ({ bad, how, children }: { bad: boolean; how: string; children: ReactNode }) => (
  <span className="block min-w-0">
    {children}
    {bad && (
      <span role="alert" className="mt-1 block text-[13px] leading-5 text-(--s-bad)">
        {how}
      </span>
    )}
  </span>
);

/** Rupees: "1.75 cr", "98 lakh" and full numbers all do. */
export function Money({ value, onChange, className = '', ...rest }: { value: number; onChange: (v: number) => void } & Plain) {
  const { bad, props } = useRead(value, rupees, (t) => readRupees(t || '0') ?? undefined, onChange);
  return (
    <Told bad={bad} how="Write it as 1,75,00,000 or 1.75 cr">
      <input {...rest} {...props} inputMode="text" autoComplete="off" className={`${INPUT} tabular-nums ${className}`} />
    </Told>
  );
}
/** A whole or decimal number; empty is null, where that is allowed. */
export function Num({ value, onChange, empty = true, decimals = false, className = '', ...rest }: { value: number | null; onChange: (v: number | null) => void; empty?: boolean; decimals?: boolean } & Plain) {
  const { bad, props } = useRead(value, (v) => (v === null ? '' : String(v)), (t) => (t.trim() === '' ? (empty ? null : undefined) : (decimals ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(t.trim().replaceAll(',', '')) ? Number(t.replaceAll(',', '')) : undefined), onChange);
  return (
    <Told bad={bad} how={decimals ? 'A number, such as 2.5' : 'A whole number'}>
      <input {...rest} {...props} inputMode={decimals ? 'decimal' : 'numeric'} autoComplete="off" className={`${INPUT} tabular-nums ${className}`} />
    </Told>
  );
}
/** Feet and inches; empty follows what is drawn. */
export function Feet({ value, onChange, className = '', ...rest }: { value: number | null; onChange: (v: number | null) => void } & Plain) {
  const { bad, props } = useRead(value, (v) => (v === null ? '' : feet(v)), (t) => (t.trim() === '' ? null : (readFeet(t) ?? undefined)), onChange);
  return (
    <Told bad={bad} how="Such as 13 6">
      <input {...rest} {...props} autoComplete="off" className={`${INPUT} tabular-nums ${className}`} />
    </Told>
  );
}

/** What a search looks for. */
export const Search = ({ className = 'sm:w-[250px]', ...rest }: ComponentProps<'input'>) => (
  <label className={`relative block w-full ${className}`}>
    <Icon name="search" className="pointer-events-none absolute top-[11px] left-3 text-(--s-mute)" />
    <Input type="search" {...rest} className="!bg-[#f8f9fa] pl-9 focus:!bg-white" />
  </label>
);

/** A row of choices, the one in force raised; with how many there are of each, if that is known. */
export function Choice<T extends string>({ options, value, onPick, label }: { options: { value: T; label: ReactNode; count?: number }[]; value: T; onPick: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full overflow-x-auto rounded-[12px] bg-[#eff1f4] p-1 [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onPick(o.value)}
          className={`flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-[8px] px-3 text-[14px] whitespace-nowrap transition-colors duration-150 ${o.value === value ? 'bg-white shadow-[0_1px_3px_rgb(16_24_40/0.14)]' : 'text-(--s-ink2) hover:text-(--s-ink)'}`}
        >
          {o.label}
          {o.count !== undefined && <span className={`-mr-1 min-w-6 rounded-[7px] px-1.5 text-center text-[12px] leading-5 font-medium tabular-nums ${o.value === value ? 'bg-(--s-act) text-white' : 'bg-[#e0e4e9] text-(--s-ink)'}`}>{count(o.count)}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- over the page

/** A question over the page. The keyboard stays inside; Escape closes it. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={box}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className={`desk-pop desk-dialog m-auto max-h-[88dvh] w-[calc(100vw-32px)] overflow-hidden rounded-[20px] p-0 ${wide ? 'max-w-[680px]' : 'max-w-[460px]'}`}
    >
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-center justify-between gap-4 px-6 pt-5">
          <h2 className="text-[20px] leading-8 font-semibold tracking-[-0.01em]">{title}</h2>
          <IconAct icon="close" label="Close" onClick={onClose} className="-mr-2" />
        </div>
        <div className="scroll-sheet min-h-0 overflow-y-auto px-6 pt-3 pb-6">{children}</div>
      </div>
    </dialog>
  );
}

/** What hasn't been saved, and the two things to do about it. */
export function SaveBar({ show, busy, wrong, onSave, onDrop, children }: { show: boolean; busy: boolean; wrong?: string; onSave: () => void; onDrop: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!show) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [show]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 md:left-(--side)"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.22, ease: EASE }}
        >
          <div className="desk-pop pointer-events-auto flex w-full max-w-[720px] flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-[16px] p-3 pl-5">
            <div className="mr-auto min-w-0 flex-1 basis-[220px] text-[14px] leading-5" role="status">
              {wrong ? <span className="text-(--s-bad)">{wrong}</span> : children}
            </div>
            <Button kind="bare" onClick={onDrop} disabled={busy}>
              Discard
            </Button>
            <Button kind="act" onClick={onSave} busy={busy}>
              {busy ? 'Saving' : 'Save'}
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
