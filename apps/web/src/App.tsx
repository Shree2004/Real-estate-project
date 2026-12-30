import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { follow, useSite } from './data/useProject';
import { TowerPage } from './features/tower/TowerPage';
import { FloorPage } from './features/floor/FloorPage';
import { UnitPage } from './features/unit/UnitPage';
import { WalkPage } from './features/unit/WalkPage';
import { Mishap } from './components/Mishap';
import { VisitSheet } from './components/VisitSheet';
import { LegalPage } from './features/legal/LegalPage';

// Admin is a separate lazy-loaded chunk so buyers never download it.
const AdminApp = lazy(() => import('./admin/AdminApp'));

/** The pages for buyers: shown once it is known what to show. */
function Site() {
  const ready = useSite((s) => s.ready);
  useEffect(follow, []);
  // As it stands in Settings.
  const title = useSite(({ project: p }) => `${[p.name, p.city].filter(Boolean).join(', ')} | ${p.tagline || p.branding.wordmark}`);
  useEffect(() => void (document.title = title), [title]);
  if (!ready) return null;
  return (
    <>
      <Outlet />
      <VisitSheet />
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Mishap>
        <Routes>
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={null}>
                <AdminApp />
              </Suspense>
            }
          />
          <Route element={<Site />}>
            <Route path="/floor/:floor" element={<FloorPage />} />
            <Route path="/unit/:unit" element={<UnitPage />} />
            <Route path="/unit/:unit/walk/:room" element={<WalkPage />} />
            <Route path="/legal" element={<LegalPage />} />
            <Route path="*" element={<TowerPage />} />
          </Route>
        </Routes>
      </Mishap>
    </BrowserRouter>
  );
}
