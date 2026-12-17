import type { Project } from '@re/shared';

const LINKS = ['The Tower', 'Residences', 'Location', 'Amenities'];

/** Header floating over the photo: wordmark, glass link pill, and the main call to action. */
export function NavBar({ project }: { project: Project }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 p-4 md:p-6 lg:px-8">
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
        {LINKS.map((l, i) => (
          <a
            key={l}
            href="#"
            className={`rounded-full px-5 py-2.5 text-[11px] font-semibold tracking-[0.18em] uppercase transition-colors ${
              i === 0 ? 'bg-white/14 text-white' : 'text-white/70 hover:text-white'
            }`}
          >
            {l}
          </a>
        ))}
      </nav>

      <div className="pointer-events-auto flex items-center gap-2">
        <a
          href="#"
          className="hidden h-11 items-center rounded-full bg-brass-400 px-6 text-[11px] font-bold tracking-[0.18em] whitespace-nowrap text-ink-950 uppercase shadow-[0_10px_30px_-12px_rgba(0,0,0,.5)] transition-colors hover:bg-brass-300 sm:flex"
        >
          Book a visit
        </a>
        <button aria-label="Menu" className="glass grid size-10 place-items-center rounded-full lg:hidden">
          <span className="block h-px w-4 bg-white shadow-[0_5px_0_#fff,0_-5px_0_#fff]" />
        </button>
      </div>
    </header>
  );
}
