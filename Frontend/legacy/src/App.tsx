import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './components/RequireAuth';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { ScansPage } from './pages/ScansPage';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route index element={<PlaceholderPage slot="dashboard" />} />
        <Route path="scans" element={<ScansPage />} />
        <Route path="duplicates" element={<PlaceholderPage slot="duplicates" />} />
        <Route path="history" element={<PlaceholderPage slot="history" />} />
        <Route path="compare" element={<PlaceholderPage slot="compare" />} />
        <Route path="pairing" element={<PlaceholderPage slot="pairing" />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
