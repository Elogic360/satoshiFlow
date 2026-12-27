import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext.js';
import { LoginPage } from './auth/LoginPage.js';
import { RegisterPage } from './auth/RegisterPage.js';
import { SidebarLayout } from './layout/SidebarLayout.js';
import { DevelopersPage } from './pages/DevelopersPage.js';
import { LandingPage } from './pages/LandingPage.js';
import { LayawayPage } from './pages/LayawayPage.js';
import { LedgerPage } from './pages/LedgerPage.js';
import { MicrocreditsPage } from './pages/MicrocreditsPage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { PaymentsPage } from './pages/PaymentsPage.js';
import { SubscriptionsPage } from './pages/SubscriptionsPage.js';
import { WalletsPage } from './pages/WalletsPage.js';

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/dashboard" element={<SidebarLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="wallets" element={<WalletsPage />} />
          <Route path="ledger" element={<LedgerPage />} />
          <Route path="developers" element={<DevelopersPage />} />
          <Route path="subscriptions" element={<SubscriptionsPage />} />
          <Route path="layaway" element={<LayawayPage />} />
          <Route path="microcredits" element={<MicrocreditsPage />} />
        </Route>
        <Route path="/payments" element={<Navigate to="/dashboard/payments" replace />} />
        <Route path="/wallets" element={<Navigate to="/dashboard/wallets" replace />} />
        <Route path="/ledger" element={<Navigate to="/dashboard/ledger" replace />} />
        <Route path="/developers" element={<Navigate to="/dashboard/developers" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
