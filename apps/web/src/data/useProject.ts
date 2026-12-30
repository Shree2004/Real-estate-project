import { create } from 'zustand';
import { kingHeights, assemble, publicProject, type Project, type SiteData } from '@re/shared';

/**
 * Where the site's words, prices and availability come from:
 *  live  the API answered
 *  none  this copy of the site has no API, or no database behind it yet: the sample project
 *  down  there should be one, but it doesn't answer: the last copy kept here, or the sample
 */
type Source = 'asking' | 'live' | 'none' | 'down';

const KEPT = 're:project';
const sample = publicProject(kingHeights);

function kept(): { text: string; project: Project } | null {
  try {
    const text = localStorage.getItem(KEPT);
    return text ? { text, project: assemble(kingHeights, JSON.parse(text) as SiteData) } : null;
  } catch {
    return null;
  }
}
const start = kept();

export const useSite = create<{ project: Project; source: Source; ready: boolean }>(() => ({ project: start?.project ?? sample, source: 'asking', ready: !!start }));

let last = start?.text ?? '';
let asked = 0;
let again: ReturnType<typeof setTimeout> | undefined;

/** Asks for the project as it is now. The same answer as before changes nothing on the page. */
export async function refresh() {
  asked = Date.now();
  clearTimeout(again);
  try {
    const r = await fetch('/api/public/project', { signal: AbortSignal.timeout(8000) });
    const json = r.headers.get('content-type')?.includes('json');
    if (r.ok ? !json : json && (await r.clone().json()).code === 'not-connected') {
      last = '';
      localStorage.removeItem(KEPT);
      return useSite.setState({ project: sample, source: 'none', ready: true });
    }
    if (!r.ok) throw new Error(String(r.status));
    const text = await r.text();
    if (text === last) return useSite.setState({ source: 'live', ready: true });
    useSite.setState({ project: assemble(kingHeights, JSON.parse(text) as SiteData), source: 'live', ready: true });
    last = text;
    localStorage.setItem(KEPT, text);
  } catch {
    // (Storage may be full or switched off: the page itself is up to date all the same.)
    useSite.setState({ source: 'down', ready: true });
    again = setTimeout(() => document.visibilityState === 'visible' && void refresh(), 10_000);
  }
}

/** Begins asking; called once, by the public site. Coming back to the tab asks again. */
export function follow() {
  void refresh();
  // The sample has made-up prices: only when the answer is far too late, rather than an empty page.
  const slow = setTimeout(() => useSite.setState({ ready: true }), 3000);
  const back = () => document.visibilityState === 'visible' && Date.now() - asked > 20_000 && void refresh();
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  return () => {
    clearTimeout(slow);
    clearTimeout(again);
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('focus', back);
  };
}

/** The project of this site. */
export const useProject = (): Project => useSite((s) => s.project);
