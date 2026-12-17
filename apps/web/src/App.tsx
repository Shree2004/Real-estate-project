import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { TowerPage } from './features/tower/TowerPage';
import { FloorPage } from './features/floor/FloorPage';
import { UnitPage } from './features/unit/UnitPage';
import { WalkPage } from './features/unit/WalkPage';

// Admin is a separate lazy-loaded chunk so buyers never download it.
const AdminApp = lazy(() => import('./admin/AdminApp'));
// Dev-only asset tools; tree-shaken out of production builds.
const BakeHero = import.meta.env.DEV ? lazy(() => import('./dev/BakeHero')) : null;

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={null}>
              <AdminApp />
            </Suspense>
          }
        />
        {BakeHero && (
          <Route
            path="/dev/bake-hero"
            element={
              <Suspense fallback={null}>
                <BakeHero />
              </Suspense>
            }
          />
        )}
        <Route path="/floor/:floor" element={<FloorPage />} />
        <Route path="/unit/:unit" element={<UnitPage />} />
        <Route path="/unit/:unit/walk/:room" element={<WalkPage />} />
        <Route path="*" element={<TowerPage />} />
      </Routes>
    </BrowserRouter>
  );
}
