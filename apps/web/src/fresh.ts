/** Whether the site has been updated since this page was opened. */
export async function updated() {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  try {
    const page = await fetch(window.location.pathname, { cache: 'no-store' });
    return !!mine && page.ok && !(await page.text()).includes(mine);
  } catch {
    return false; // No connection: loading again would leave nothing at all.
  }
}

/** Someone has written something that loading again would lose. */
const writing = () => [...document.querySelectorAll<HTMLInputElement>('input:not([type=checkbox], [type=radio]), textarea')].some((f) => f.value !== '');

/** Not asked more often than this: ms. */
const REST = 30_000;

/**
 * A phone keeps a page open for days, and shows it again as it was. So whoever comes back to one is given
 * the new version, if there is one, at the same address.
 */
export function stayFresh() {
  let asked = Date.now();
  const back = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - asked < REST || writing()) return;
    asked = Date.now();
    if ((await updated()) && !writing()) window.location.reload();
  };
  document.addEventListener('visibilitychange', () => void back());
  window.addEventListener('pageshow', () => void back());
}
