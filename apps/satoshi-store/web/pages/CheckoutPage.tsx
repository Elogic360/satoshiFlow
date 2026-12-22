import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createOrder } from '../api.js';
import { useCart } from '../cart.js';
import type { Book } from '../types.js';

export function CheckoutPage({ books }: { books: Book[] }) {
  const cart = useCart();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function onPay() {
    setBusy(true);
    setError(null);
    try {
      const order = await createOrder({
        items: cart.items,
        ...(email ? { customerEmail: email } : {}),
      });
      cart.clear();
      if (order.checkoutUrl) {
        window.location.assign(order.checkoutUrl);
        return;
      }
      navigate(`/orders/${order.id}/return`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
      setBusy(false);
    }
  }

  if (!lines.length) {
    return (
      <div className="panel">
        <h1>Checkout</h1>
        <p className="muted">Cart is empty.</p>
        <Link to="/">Browse books</Link>
      </div>
    );
  }

  return (
    <section className="panel" style={{ maxWidth: 560 }}>
      <h1>Checkout</h1>
      <p className="muted">
        You will be redirected to SatoshiFlow Hosted Checkout. This store never marks an order
        paid from the return URL — only a cryptographically verified webhook unlocks your
        receipt.
      </p>
      <ul>
        {lines.map(({ item, book }) => (
          <li key={book.sku}>
            {book.title} × {item.quantity} — {book.priceSats * item.quantity} sats
          </li>
        ))}
      </ul>
      <p className="price">Total {totalSats.toLocaleString()} sats</p>
      <label className="muted" style={{ display: 'grid', gap: '0.35rem' }}>
        Email (optional)
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="reader@example.com"
          style={{
            padding: '0.6rem 0.7rem',
            borderRadius: '0.5rem',
            border: '1px solid var(--line)',
            background: 'var(--ink)',
            color: 'var(--text)',
          }}
        />
      </label>
      {error && <p style={{ color: 'var(--bad)' }}>{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void onPay()}>
          {busy ? 'Creating payment…' : 'Pay with SatoshiFlow'}
        </button>
        <Link className="btn btn--ghost" to="/">
          Cancel
        </Link>
      </div>
    </section>
  );
}
