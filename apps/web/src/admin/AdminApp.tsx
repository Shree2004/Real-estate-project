import './admin.css';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { can, type Action } from '@re/shared';
import { lookAtAlerts } from './alerts';
import { ApiError, wordsOf } from './api';
import { Account } from './Account';
import { Activity } from './Activity';
import { Backups } from './Backups';
import { Dashboard } from './Dashboard';
import { Enquiries } from './Enquiries';
import { Floor } from './Floor';
import { count, ROLE_NAME } from './format';
import { CodeSetup, Join, Login, Setup, Unreachable } from './Gate';
import { Home } from './Home';
import { Homes } from './Homes';
import { People } from './People';
import { Settings } from './Settings';
import { hush, load, logout, start, useDesk, watch } from './store';
import { Types } from './Types';
import { Button, Face, Icon, IconAct, type IconName } from './ui';

const PAGES: { to: string; name: string; icon: IconName; may?: Action }[] = [
  { to: '/admin', name: 'Dashboard', icon: 'dashboard' },
  { to: '/admin/homes', name: 'Homes', icon: 'homes' },
  { to: '/admin/enquiries', name: 'Enquiries', icon: 'enquiries' },
  { to: '/admin/types', name: 'Home types', icon: 'types' },
  { to: '/admin/settings', name: 'Settings', icon: 'settings', may: 'settings' },
  { to: '/admin/people', name: 'People', icon: 'people', may: 'people' },
  { to: '/admin/activity', name: 'Activity', icon: 'log', may: 'activity' },
  { to: '/admin/backups', name: 'Backups', icon: 'copy', may: 'backups' },
];

/** The way round the panel. Folded, it keeps its signs only. */
function Side({ onGo, folded = false, onFold }: { onGo?: () => void; folded?: boolean; onFold?: () => void }) {
  const { me, fresh, details } = useDesk();
  const { pathname } = useLocation();
  const row = `flex h-[38px] w-full items-center rounded-[10px] text-[14px] transition-colors duration-150 ${folded ? 'justify-center' : 'gap-3 px-3'}`;
  const quiet = `${row} text-(--s-ink2) hover:bg-(--s-raise) hover:text-(--s-ink)`;
  const word = (t: React.ReactNode) => (folded ? <span className="sr-only">{t}</span> : t);
  return (
    <nav aria-label="Admin panel" className="flex h-full flex-col px-3">
      <div className={`flex items-center pt-4 ${folded ? 'justify-center' : 'justify-between gap-2 pl-1'}`}>
        {onFold && !folded && (
          <Link to="/admin" onClick={onGo} className="min-w-0 rounded-[8px]">
            <span className="block truncate text-[16px] leading-6 font-semibold">{details?.name}</span>
            <span className="block text-[13px] leading-5 text-(--s-mute)">Admin panel</span>
          </Link>
        )}
        {onFold && <IconAct icon="side" label={folded ? 'Unfold the menu' : 'Fold the menu'} onClick={onFold} />}
      </div>
      <ul className="mt-5 space-y-1">
        {PAGES.filter((p) => !p.may || can(me!.role, p.may)).map((p) => {
          // A floor is part of the homes.
          const on = p.to === '/admin' ? pathname === '/admin' || pathname === '/admin/' : pathname.startsWith(p.to) || (p.to === '/admin/homes' && pathname.startsWith('/admin/floors'));
          const news = p.to === '/admin/enquiries' && fresh > 0;
          return (
            <li key={p.to}>
              <Link to={p.to} onClick={onGo} title={folded ? p.name : undefined} aria-current={on ? 'page' : undefined} className={on ? `${row} bg-(--s-pick) font-medium` : quiet}>
                <span className="relative">
                  <Icon name={p.icon} />
                  {folded && news && <span className="absolute -top-1 -right-1 size-2 rounded-full bg-[#2f5fe8] ring-2 ring-white" />}
                </span>
                {word(p.name)}
                {!folded && news && (
                  <span className="ml-auto min-w-6 rounded-[7px] bg-[#2f5fe8] px-1.5 text-center text-[12px] leading-5 font-medium text-white tabular-nums" title={`${fresh} new`}>
                    {count(fresh)}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="-mx-3 mt-auto border-t border-(--s-line) px-3 py-3">
        <Link to="/admin/account" onClick={onGo} title={folded ? me!.name : undefined} aria-current={pathname.startsWith('/admin/account') ? 'page' : undefined} className={`mb-1 flex items-center rounded-[10px] py-2 transition-colors duration-150 hover:bg-(--s-raise) ${folded ? 'justify-center' : 'gap-3 px-2'} ${pathname.startsWith('/admin/account') ? 'bg-(--s-pick) [&>span:first-child]:bg-white' : ''}`}>
          <Face name={me!.name} className="size-8" />
          <span className={folded ? 'sr-only' : 'min-w-0'}>
            <span className="block truncate text-[14px] leading-5 font-medium">{me!.name}</span>
            <span className="block text-[13px] leading-4 text-(--s-mute)">{ROLE_NAME[me!.role]}</span>
          </span>
        </Link>
        <a href="/" target="_blank" rel="noreferrer" title={folded ? 'See the site' : undefined} className={quiet}>
          <Icon name="site" /> {word('See the site')}
        </a>
        <button type="button" onClick={() => void logout()} title={folded ? 'Log out' : undefined} className={`${quiet} cursor-pointer`}>
          <Icon name="out" /> {word('Log out')}
        </button>
      </div>
    </nav>
  );
}

function Toast() {
  const toast = useDesk((s) => s.toast);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4 md:left-(--side)">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            className="desk-pop pointer-events-auto flex items-center gap-2 rounded-[14px] py-2 pr-2 pl-4 text-[14px] leading-5"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            <span className={toast.bad ? 'text-(--s-bad)' : ''}>{toast.text}</span>
            {toast.undo && (
              <Button
                kind="bare"
                className="h-8 px-3 !text-(--s-ink) underline underline-offset-2"
                onClick={() => {
                  toast.undo!();
                  hush();
                }}
              >
                Undo
              </Button>
            )}
            <IconAct icon="close" label="Close" onClick={hush} className="!size-8" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Desk() {
  const { me, loaded, fresh, details } = useDesk();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  const [folded, setFolded] = useState(() => localStorage.getItem('re:desk-folded') === '1');
  const fold = () => {
    setFolded(!folded);
    localStorage.setItem('re:desk-folded', folded ? '0' : '1');
  };
  const [failed, setFailed] = useState('');
  useEffect(() => {
    load().catch((e) => setFailed(wordsOf(e)));
    void lookAtAlerts().catch(() => {});
    return watch();
  }, [me!.id]);
  // From an alert (public/alerts.js): there is news, or this is the page it is about.
  const go = useNavigate();
  useEffect(() => {
    const hear = (e: MessageEvent<{ news?: true; go?: string }>) => {
      if (e.data?.news) void load().catch(() => {});
      if (e.data?.go?.startsWith('/admin')) void go(e.data.go);
    };
    navigator.serviceWorker?.addEventListener('message', hear);
    return () => navigator.serviceWorker?.removeEventListener('message', hear);
  }, [go]);
  useEffect(() => {
    const page = (PAGES.slice(1).find((p) => pathname.startsWith(p.to)) ?? PAGES[0]).name;
    document.title = `${fresh ? `(${fresh}) ` : ''}${page}, ${details?.name ?? 'admin panel'}`;
  }, [pathname, fresh, details]);

  if (!loaded) return failed ? <Unreachable retry={() => (setFailed(''), void load().catch((e) => setFailed(wordsOf(e))))} /> : <div className="desk h-full" />;
  const may = (a: Action, el: React.ReactNode) => (can(me!.role, a) ? el : <Navigate to="/admin" replace />);
  return (
    <div className="desk h-full overflow-y-auto" style={{ '--side': folded ? '68px' : '248px' } as React.CSSProperties}>
      <aside className="desk-side fixed inset-y-0 left-0 z-20 hidden w-(--side) overflow-y-auto border-r md:block">
        <Side folded={folded} onFold={fold} />
      </aside>
      <header className="desk-side sticky top-0 z-20 flex items-center justify-between border-b px-4 py-2 md:hidden">
        <span className="text-[17px] font-semibold">{details?.name}</span>
        <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} className="flex h-10 items-center gap-2 rounded-[10px] px-3 text-[15px]">
          <Icon name={menu ? 'close' : 'menu'} /> Menu{fresh > 0 && !menu ? `, ${fresh} new` : ''}
        </button>
      </header>
      {menu && (
        <div className="fixed inset-x-0 top-14 bottom-0 z-20 overflow-y-auto bg-white md:hidden">
          <Side onGo={() => setMenu(false)} />
        </div>
      )}
      <main className="md:pl-(--side)">
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="homes" element={<Homes />} />
          <Route path="homes/:id" element={<Home />} />
          <Route path="floors/:tower/:floor" element={<Floor />} />
          <Route path="enquiries" element={<Enquiries />} />
          <Route path="enquiries/:id" element={<Enquiries />} />
          <Route path="types" element={<Types />} />
          <Route path="settings" element={may('settings', <Settings />)} />
          <Route path="people" element={may('people', <People />)} />
          <Route path="activity" element={may('activity', <Activity />)} />
          <Route path="backups" element={may('backups', <Backups />)} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
      <Toast />
    </div>
  );
}

/** /admin: loaded by itself, so buyers never download it. */
export default function AdminApp() {
  const { me, setup } = useDesk();
  const { pathname, hash } = useLocation();
  const [failed, setFailed] = useState<false | { missing?: string }>(false);
  const begin = () => {
    setFailed(false);
    start().catch((e) => setFailed({ missing: e instanceof ApiError && e.code === 'not-connected' ? e.message : undefined }));
  };
  useEffect(begin, []);
  useEffect(() => {
    const before = document.title;
    if (!me) document.title = 'Admin panel';
    return () => void (document.title = before);
  }, [me]);
  // Another link in the same tab is another person.
  if (/^\/admin\/join\/?$/.test(pathname)) return <Join key={hash} />;
  if (failed) return <Unreachable retry={begin} missing={failed.missing} />;
  if (me === undefined) return <div className="desk h-full" />;
  if (!me) return setup ? <Setup /> : <Login />;
  if (me.needsCode) return <CodeSetup />;
  return <Desk />;
}
