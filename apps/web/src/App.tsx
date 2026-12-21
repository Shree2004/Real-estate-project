import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { TowerPage } from './features/tower/TowerPage';
import { FloorPage } from './features/floor/FloorPage';
import { UnitPage } from './features/unit/UnitPage';
import { WalkPage } from './features/unit/WalkPage';
import { VisitSheet } from './components/VisitSheet';
import { LegalPage } from './features/legal/LegalPage';

// Admin is a separate lazy-loaded chunk so buyers never download it.
const AdminApp = lazy(() => import('./admin/AdminApp'));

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
        <Route path="/floor/:floor" element={<FloorPage />} />
        <Route path="/unit/:unit" element={<UnitPage />} />
        <Route path="/unit/:unit/walk/:room" element={<WalkPage />} />
        <Route path="/legal" element={<LegalPage />} />
        <Route path="*" element={<TowerPage />} />
      </Routes>
      <VisitSheet />
    </BrowserRouter>
  );
}
