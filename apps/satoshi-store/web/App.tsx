import { useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { fetchBooks } from './api.js';
import { useCart } from './cart.js';
import { CartDrawer } from './components/CartDrawer.js';
import { AdminOrdersPage } from './pages/AdminOrdersPage.js';
import { BookDetailPage } from './pages/BookDetailPage.js';
import { CataloguePage } from './pages/CataloguePage.js';
import { CheckoutPage } from './pages/CheckoutPage.js';
import { BookClubPage } from './pages/BookClubPage.js';
import { LayawayPage } from './pages/LayawayPage.js';
import { OrderReturnPage } from './pages/OrderReturnPage.js';
import { ReaderPage } from './pages/ReaderPage.js';
import type { Book } from './types.js';

export function App() {
  const cart = useCart();
  const [books, setBooks] = useState<Book[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchBooks()
      .then((data) => {
        if (!cancelled) {
          setBooks(data);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load catalogue');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <div className="brand__mark">
            Satoshi <span>Store</span>
          </div>
          <div className="brand__tag">Bitcoin bookshop</div>
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end>
            Catalogue
          </NavLink>
          <NavLink to="/book-club">Book Club</NavLink>
          <NavLink to="/admin/orders">Orders</NavLink>
          <button type="button" className="cart-chip" onClick={() => setCartOpen(true)}>
            Cart <strong>{cart.count}</strong>
          </button>
        </nav>
      </header>

      <main>
        {loadError && (
          <div className="panel" style={{ marginBottom: '1rem', color: 'var(--bad)' }}>
            {loadError}
          </div>
        )}
        <Routes>
          <Route path="/" element={<CataloguePage books={books} />} />
          <Route
            path="/books/:sku"
            element={<BookDetailPage books={books} onAdded={() => setCartOpen(true)} />}
          />
          <Route path="/checkout" element={<CheckoutPage books={books} />} />
          <Route path="/cart" element={<CheckoutPage books={books} />} />
          <Route path="/book-club" element={<BookClubPage />} />
          <Route path="/layaway" element={<LayawayPage />} />
          <Route path="/reader/:sku" element={<ReaderPage />} />
          <Route path="/orders/:id/return" element={<OrderReturnPage />} />
          <Route path="/admin/orders" element={<AdminOrdersPage />} />
        </Routes>
      </main>

      <footer className="footer">
        Independent merchant demo · talks to SatoshiFlow only via @satoshiflow/sdk-js + signed
        webhooks
      </footer>

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} books={books} />
    </div>
  );
}
