import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchOrders, fetchWebhookLog } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.js';
import type { StoreOrder, WebhookAuditEntry } from '../types.js';

export function AdminOrdersPage() {
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [log, setLog] = useState<WebhookAuditEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [nextOrders, nextLog] = await Promise.all([fetchOrders(), fetchWebhookLog()]);
        if (!cancelled) {
          setOrders(nextOrders);
          setLog(nextLog);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load');
        }
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <section className="panel">
      <h1>Store orders & webhook log</h1>
      <p className="muted">
        Merchant-local view only. Webhook rows are cryptographically verified SatoshiFlow
        deliveries (HMAC + eventId dedupe).
      </p>
      {error && <p style={{ color: 'var(--bad)' }}>{error}</p>}

      <h2>Orders</h2>
      <table className="table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Status</th>
            <th>Payment</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>
                <Link to={`/orders/${order.id}/return`}>{order.id}</Link>
              </td>
              <td>
                <StatusBadge status={order.status} />
              </td>
              <td>
                <code>{order.paymentIntentId ?? '—'}</code>
              </td>
              <td>{order.totalSats.toLocaleString()} sats</td>
            </tr>
          ))}
          {!orders.length && (
            <tr>
              <td colSpan={4} className="muted">
                No orders yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <h2>Webhook audit</h2>
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Event</th>
            <th>Result</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {log.map((entry) => (
            <tr key={entry.id}>
              <td>{new Date(entry.receivedAt).toLocaleString()}</td>
              <td>
                <code>{entry.eventType}</code>
                <div className="muted">{entry.eventId}</div>
              </td>
              <td>
                {entry.duplicate ? 'duplicate' : entry.accepted ? 'accepted' : 'rejected'}
              </td>
              <td>{entry.detail}</td>
            </tr>
          ))}
          {!log.length && (
            <tr>
              <td colSpan={4} className="muted">
                No webhook deliveries recorded.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
