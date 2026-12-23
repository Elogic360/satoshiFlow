import { NavLink, Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.js';

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/payments', label: 'Payments' },
  { to: '/wallets', label: 'Wallets & Nodes' },
  { to: '/ledger', label: 'Ledger & Reconciliation' },
  { to: '/developers', label: 'Developer Portal' },
] as const;

export function SidebarLayout() {
  const auth = useAuth();
  if (!auth.isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="stack">
          <div className="brand">
            <div className="brand-mark">₿</div>
            <div>
              <h1>SatoshiFlow</h1>
              <p>Merchant Portal</p>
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