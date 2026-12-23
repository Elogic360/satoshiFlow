import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchDownload, fetchOrder } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.js';
import type { StoreOrder } from '../types.js';

export function OrderReturnPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<StoreOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<{
    receiptCode: string;
    books: Array<{ sku: string; title: string; downloadToken: string }>;
  } | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const next = await fetchOrder(id!);
        if (cancelled) return;
        setOrder(next);
        setError(null);
        if (next.status === 'PAID') {
          try {
            const receipt = await fetchDownload(next.id);
            if (!cancelled) {
              setDownload({
                receiptCode: receipt.receiptCode,
                books: receipt.books,
              });
            }
          } catch {
            // Receipt endpoint may race the status flip by a moment.
          }
        }
        if (
          next.status === 'PENDING_PAYMENT' ||
          next.status === 'PAYMENT_DETECTED' ||
          next.status === 'UNDERPAID'
        ) {
          timer = setTimeout(() => void poll(), 2000);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load order');
          timer = setTimeout(() => void poll(), 3000);
        }
      }
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id]);

  if (!id) {
    return <div className="panel">Missing order id</div>;
  }

  return (
    <section className="panel">
      <h1>Order receipt</h1>
      <p className="muted">
        Status below is polled from this store&apos;s API. Fulfillment changes only when
        SatoshiFlow delivers a verified webhook — not from this page&apos;s URL.
      </p>
      {error && <p style={{ color: 'var(--bad)' }}>{error}</p>}
      {!order && !error && <p className="muted">Loading order…</p>}
      {order && (
        <>
          <p>
            <strong>Order</strong> <code>{order.id}</code>
          </p>
          <p>
            <StatusBadge status={order.status} />
          </p>
          {order.paymentIntentId && (
            <p className="muted">
              SatoshiFlow payment: <code>{order.paymentIntentId}</code>
            </p>
          )}
          <ul>
            {order.lines.map((line) => (
              <li key={line.sku}>
                {line.title} × {line.quantity}
              </li>
            ))}
          </ul>

          {order.status === 'PENDING_PAYMENT' && (
            <p>
              <span className="pulse-wait" />
              Waiting for SatoshiFlow webhook after you pay in Hosted Checkout…
            </p>
          )}
          {order.status === 'PAYMENT_DETECTED' && (
            <p>
              <span className="pulse-wait" />
              Payment detected (0-conf / first evidence). Waiting for confirmed{' '}
              <strong>PAID</strong> webhook before unlocking downloads.
            </p>
          )}
          {order.status === 'EXPIRED' && (
            <p style={{ color: 'var(--bad)' }}>This payment expired. Start a new checkout.</p>
          )}
          {order.status === 'UNDERPAID' && (
            <p style={{ color: 'var(--warn)' }}>
              Underpaid according to SatoshiFlow. Receipt stays locked.
            </p>
          )}
          {order.status === 'FAILED' && (
            <p style={{ color: 'var(--bad)' }}>Payment failed.</p>
          )}

          {order.status === 'PAID' && download && (
            <div className="receipt-box">
              <h2 style={{ marginTop: 0 }}>Digital receipt unlocked</h2>
              <p>
                Receipt code: <code>{download.receiptCode}</code>
              </p>
              <ul>
                {download.books.map((book) => (
                  <li key={book.sku}>
                    {book.title} — token <code>{book.downloadToken}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {order.status === 'PAID' && !download && (
            <p className="muted">Paid — fetching receipt…</p>
          )}
        </>
      )}
      <div className="btn-row">
        <Link className="btn btn--ghost" to="/">
          Catalogue
        </Link>
        <Link className="btn btn--ghost" to="/admin/orders">
          Store orders
        </Link>
      </div>
    </section>
  );
}
