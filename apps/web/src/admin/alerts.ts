import { create } from 'zustand';
import { get, post } from './api';

/**
 * Alerts on this device for each new enquiry, also with the panel closed: public/alerts.js shows them,
 * the API sends them (apps/api/src/routes/alerts.ts).
 *  on, off   can be turned over
 *  blocked   the person, or their office, told the browser no
 *  install   an iPhone or iPad: only from the home screen
 *  none      this browser can't
 */
type State = 'asking' | 'on' | 'off' | 'blocked' | 'install' | 'none';
export const useAlerts = create<{ state: State }>(() => ({ state: 'asking' }));
const say = (state: State) => useAlerts.setState({ state });

const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const able = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

interface Known {
  /** The site's public key, by which the browser knows who may write. */
  key: string;
  /** This person's devices, by their address. */
  on: string[];
}
const here = async () => (await navigator.serviceWorker.getRegistration('/admin'))?.pushManager.getSubscription();
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** How it stands on this device, for whoever is logged in. */
export async function lookAtAlerts() {
  if (!able) return say(apple ? 'install' : 'none');
  if (Notification.permission === 'denied') return say('blocked');
  const mine = await here();
  if (!mine || Notification.permission !== 'granted') return say('off');
  const { on } = await get<Known>('/alerts');
  say(on.includes(mine.endpoint) ? 'on' : 'off');
}

/** Asks the browser, then tells the server where to send. To be called from a click. */
export async function alertsOn() {
  if ((await Notification.requestPermission()) !== 'granted') return say(Notification.permission === 'denied' ? 'blocked' : 'off');
  const { key } = await get<Known>('/alerts');
  await navigator.serviceWorker.register('/alerts.js', { scope: '/admin' });
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made for another copy of the site (a laptop's, say) can't be written to from this one.
  const old = await pushManager.getSubscription();
  const same = old?.options.applicationServerKey && String(new Uint8Array(old.options.applicationServerKey)) === String(bytes(key));
  if (old && !same) await old.unsubscribe();
  const mine = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await post('/alerts', mine.toJSON());
  say('on');
}

export async function alertsOff() {
  const mine = able && (await here());
  if (mine) {
    await post('/alerts/off', { endpoint: mine.endpoint });
    await mine.unsubscribe();
  }
  if (able) say('off');
}
