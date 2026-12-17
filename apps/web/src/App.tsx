import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { TowerPage } from './features/tower/TowerPage';
import { FloorPage } from './features/floor/FloorPage';
import { UnitPlaceholder } from './features/unit/UnitPlaceholder';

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
        <Route path="/unit/:unit" element={<UnitPlaceholder />} />
        <Route path="*" element={<TowerPage />} />
      </Routes>
    </BrowserRouter>
  );
}
