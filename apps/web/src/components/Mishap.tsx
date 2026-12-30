import { Component, type ReactNode } from 'react';

/** Should a page break, words and a way on instead of an empty window. */
export class Mishap extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    if (!this.state.broken) return this.props.children;
    const panel = window.location.pathname.startsWith('/admin');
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
