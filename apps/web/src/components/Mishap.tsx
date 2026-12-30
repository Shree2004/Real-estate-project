import { Component, type ReactNode } from 'react';

/** A part of the site that wouldn't load, in the words of each browser. */
const MISSING = /dynamically imported module|module script failed|unable to preload/i;

/** Whether the site has been updated since this page was opened. */
async function updated() {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  try {
    const page = await fetch(window.location.pathname, { cache: 'no-store' });
    return !!mine && page.ok && !(await page.text()).includes(mine);
  } catch {
    return false; // No connection: loading again would leave nothing at all.
  }
}

/** Should a page break: the new version, if there is one, or else words and a way on instead of an empty window. */
export class Mishap extends Component<{ children: ReactNode }, { broken: boolean; asking: boolean }> {
  state = { broken: false, asking: false };
  static getDerivedStateFromError = () => ({ broken: true, asking: true });
  /**
   * Once the site is updated, the files an open page still needs are gone: it is loaded afresh. The old
   * page may be handed out for some seconds more, so it asks for half a minute, the words up meanwhile.
   */
  async componentDidCatch(e: Error) {
    for (let i = 0; i < (MISSING.test(e.message) ? 15 : 1); i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 2000));
      if (await updated()) return window.location.reload();
      if (i !== 0 || !MISSING.test(e.message)) this.setState({ asking: false });
    }
  }
  render() {
    if (!this.state.broken) return this.props.children;
    const panel = window.location.pathname.startsWith('/admin');
    if (this.state.asking) return <main className={`grid h-full place-items-center text-[14px] ${panel ? 'bg-white text-[#1d1f23]' : 'bg-ink-950 text-white/75'}`}>One moment</main>;
    return (
      <main role="alert" className={`grid h-full place-items-center p-6 text-center ${panel ? 'bg-white text-[#1d1f23]' : 'bg-ink-950 text-white'}`}>
        <div>
          <h1 className="text-[24px] leading-8">This page couldn’t be shown</h1>
          <p className="mt-2 text-[16px] leading-6 opacity-75">Please check your connection and load it again</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 h-11 cursor-pointer rounded-[12px] border border-current px-5 text-[15px]">
            Load it again
          </button>
        </div>
      </main>
    );
  }
}
