import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext.js';
import { LoginPage } from './auth/LoginPage.js';
import { RegisterPage } from './auth/RegisterPage.js';
import { SidebarLayout } from './layout/SidebarLayout.js';
import { DevelopersPage } from './pages/DevelopersPage.js';
import { LedgerPage } from './pages/LedgerPage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { PaymentsPage } from './pages/PaymentsPage.js';
import { WalletsPage } from './pages/WalletsPage.js';

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<SidebarLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="wallets" element={<WalletsPage />} />
          <Route path="ledger" element={<LedgerPage />} />
          <Route path="developers" element={<DevelopersPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}