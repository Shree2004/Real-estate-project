import type { Project } from '@re/shared';

const LINKS = ['The Tower', 'Residences', 'Location', 'Amenities'];

export function NavBar({ project }: { project: Project }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-4 sm:gap-4 md:p-6">
      <a href="/" className="pointer-events-auto flex min-w-0 items-center gap-2 sm:gap-3">
        <Monogram />
        <div className="leading-tight">
          <div className="whitespace-nowrap font-display text-base tracking-[0.1em] text-mist-100 sm:text-lg sm:tracking-[0.18em]">{project.branding.wordmark}</div>
          <div className="text-[10px] uppercase tracking-[0.28em] text-mist-300">{project.city}</div>
        </div>
      </a>

      <nav className="glass pointer-events-auto hidden items-center gap-1 rounded-full p-1 lg:flex">
        {LINKS.map((l, i) => (
          <a
            key={l}
            href="#"
            className={`rounded-full px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] transition-colors ${
              i === 0 ? 'bg-white/10 text-mist-100' : 'text-mist-300 hover:text-mist-100'
            }`}
          >
            {l}
          </a>
        ))}
      </nav>

      <div className="pointer-events-auto flex items-center gap-2">
        <button className="whitespace-nowrap rounded-full bg-brass-500 px-3 py-2.5 text-[10px] font-bold uppercase tracking-[0.1em] sm:px-5 sm:text-[11px] sm:tracking-[0.18em] text-ink-950 shadow-[0_8px_30px_-8px_rgba(217,168,91,0.7)] transition hover:bg-brass-400">
          Book a visit
        </button>
        <button aria-label="Menu" className="glass grid size-10 place-items-center rounded-full lg:hidden">
          <span className="block h-px w-4 bg-mist-100 shadow-[0_5px_0_var(--color-mist-100),0_-5px_0_var(--color-mist-100)]" />
        </button>
      </div>
    </header>
  );
}

function Monogram() {
  return (
    <svg viewBox="0 0 40 40" className="size-10" aria-hidden>
      <rect x="0.5" y="0.5" width="39" height="39" rx="12" fill="rgb(10 15 28 / 0.55)" stroke="rgb(255 255 255 / 0.12)" />
      <path d="M9 29 L20 10 L31 29" fill="none" stroke="var(--color-brass-400)" strokeWidth="1.6" />
      <path d="M14 29 L20 18.5 L26 29" fill="none" stroke="var(--color-mist-100)" strokeWidth="1.2" opacity="0.8" />
    </svg>
  );
}
