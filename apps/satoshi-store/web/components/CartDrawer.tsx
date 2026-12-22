import { Link } from 'react-router-dom';
import { useCart } from '../cart.js';
import type { Book } from '../types.js';

export function CartDrawer({
  open,
  onClose,
  books,
}: {
  open: boolean;
  onClose: () => void;
  books: Book[];
}) {
  const cart = useCart();
  if (!open) {
    return null;
  }

  const lines = cart.items
    .map((item) => {
      const book = books.find((b) => b.sku === item.sku);
      return book ? { item, book } : null;
    })
    .filter((line): line is { item: { sku: string; quantity: number }; book: Book } => !!line);

  const totalSats = lines.reduce(
    (sum, line) => sum + line.book.priceSats * line.item.quantity,
    0,
  );

  return (
    <>
      <button
        type="button"
        className="cart-drawer-backdrop"
        aria-label="Close cart"
        onClick={onClose}
      />
      <aside className="cart-drawer" role="dialog" aria-label="Cart">
        <header>
          <h2 style={{ fontFamily: 'var(--font-display)', margin: 0 }}>Cart</h2>
          <p className="muted" style={{ margin: '0.35rem 0 0' }}>
            Pay with Bitcoin or Lightning via SatoshiFlow Hosted Checkout.
          </p>
        </header>
        <div>
          {lines.length === 0 ? (
            <p className="muted">Your cart is empty.</p>
          ) : (
            lines.map(({ item, book }) => (
              <div className="cart-line" key={book.sku}>
                <div>
                  <strong>{book.title}</strong>
                  <div className="muted">{book.author}</div>
                  <div className="price">
                    {book.priceSats.toLocaleString()} sats · ${book.priceUsd}
                  </div>
                </div>
                <div className="qty">
                  <button
                    type="button"
                    onClick={() => cart.setQuantity(book.sku, item.quantity - 1)}
                  >
                    −
                  </button>
                  <span>{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => cart.setQuantity(book.sku, item.quantity + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <footer>
          <div style={{ marginBottom: '0.75rem' }}>
            <strong>Total:</strong>{' '}
            <span className="price">{totalSats.toLocaleString()} sats</span>
          </div>
          <div className="btn-row">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              Continue browsing
            </button>
            <Link
              className="btn btn--primary"
              to="/checkout"
              onClick={onClose}
              style={{ pointerEvents: lines.length ? 'auto' : 'none', opacity: lines.length ? 1 : 0.5 }}
            >
              Checkout
            </Link>
          </div>
        </footer>
      </aside>
    </>
  );
}
