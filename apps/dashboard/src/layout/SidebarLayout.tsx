import { NavLink, Outlet, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.js';
import { SatomotoFlowLogo } from '../pages/landing/SatomotoFlowLogo.js';

const NAV = [
  { to: '/dashboard', label: 'Overview', end: true },
  { to: '/dashboard/payments', label: 'Payments' },
  { to: '/dashboard/subscriptions', label: 'Subscriptions' },
  { to: '/dashboard/layaway', label: 'Layaway' },
  { to: '/dashboard/microcredits', label: 'Micro-Credits' },
  { to: '/dashboard/wallets', label: 'Wallets & Nodes' },
  { to: '/dashboard/ledger', label: 'Ledger & Reconciliation' },
  { to: '/dashboard/developers', label: 'Developer Portal' },
] as const;

export function SidebarLayout() {
  const auth = useAuth();
  const location = useLocation();
  if (!auth.isAuthenticated) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="stack">
          <div className="brand">
            <SatomotoFlowLogo variant="conduit" size={36} theme="dark" showWordmark={false} />
            <div>
              <p className="brand-subtitle">Merchant Portal</p>
            </div>
          </div>
          <nav className="nav-list" aria-label="Main">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={'end' in item ? item.end : false}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer">
          <div className="merchant-name">{auth.merchant?.name ?? 'Merchant'}</div>
          <div className="user-email">{auth.user?.email}</div>
          <NavLink to="/" className="nav-link" style={{ marginTop: '0.75rem' }}>
            Public site
          </NavLink>
          <button type="button" className="btn btn-ghost" style={{ marginTop: '0.75rem' }} onClick={auth.logout}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
