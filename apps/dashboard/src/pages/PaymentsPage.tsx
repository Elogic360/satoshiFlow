import { useCallback, useEffect, useState } from 'react';
import { formatApiError } from '../api/client.js';
import type { PaymentResponse, PaymentStatus } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { BusinessSwitcher } from '../components/BusinessSwitcher.js';
import { PaymentDetailDrawer } from '../components/PaymentDetailDrawer.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { canCancelPayment, derivePaymentBadges } from '../lib/paymentBadges.js';

const STATUS_OPTIONS: Array<PaymentStatus | ''> = [
  '',
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'PAID',
  'ACCOUNTED',
  'UNDERPAID',
  'EXPIRED',
  'FAILED',
];

export function PaymentsPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [payments, setPayments] = useState<PaymentResponse[]>([]);
  const [apiKeyId, setApiKeyId] = useState('');
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | ''>('');
  const [railFilter, setRailFilter] = useState('');
  const [feeModeFilter, setFeeModeFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const query = {
        limit: 100,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(apiKeyId ? { apiKeyId } : {}),
      };
      const result = await client.listPayments(query);
      setPayments(result.data);
      setError(null);
    } catch (err) {
      setError(formatApiError(err));
    }
  }, [client, statusFilter, apiKeyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = payments.filter((payment) => {
    if (railFilter && payment.rail !== railFilter) {
      return false;
    }
    if (feeModeFilter && payment.fee_mode !== feeModeFilter) {
      return false;
    }
    return true;
  });

  async function onCancel(id: string) {
    setBusyId(id);
    try {
      await client.cancelPayment(id);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Payments</h2>
        <p>Filter by rail, fee mode, and status. Open a row for node proofs.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <BusinessSwitcher value={apiKeyId} onChange={setApiKeyId} />

      <div className="filters">
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PaymentStatus | '')}
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status || 'all'} value={status}>
                {status || 'All'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rail
          <select value={railFilter} onChange={(e) => setRailFilter(e.target.value)}>
            <option value="">All</option>
            <option value="ONCHAIN">ONCHAIN</option>
            <option value="LIGHTNING">LIGHTNING</option>
            <option value="AUTO">AUTO</option>
          </select>
        </label>
        <label>
          Fee mode
          <select value={feeModeFilter} onChange={(e) => setFeeModeFilter(e.target.value)}>
            <option value="">All</option>
            <option value="CUSTOMER_PAYS">CUSTOMER_PAYS</option>
            <option value="MERCHANT_PAYS">MERCHANT_PAYS</option>
          </select>
        </label>
      </div>

      <div className="card table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Payment</th>
              <th>Rail</th>
              <th>Fee mode</th>
              <th>Badges</th>
              <th>Merchant sats</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted">
                  No payments match filters.
                </td>
              </tr>
            ) : (
              filtered.map((payment) => {
                const badges = derivePaymentBadges(payment);
                return (
                  <tr key={payment.id}>
                    <td className="mono">{payment.id}</td>
                    <td>{payment.rail}</td>
                    <td>{payment.fee_mode}</td>
                    <td>
                      <div className="badge-row">
                        <StatusBadge label={`M:${badges.merchant}`} />
                        <StatusBadge label={`F:${badges.fee}`} />
                        <StatusBadge label={`S:${badges.settlement}`} />
                      </div>
                    </td>
                    <td className="mono">{payment.fee_details.merchant_sats}</td>
                    <td className="muted">{new Date(payment.created_at).toLocaleString()}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn btn-ghost" onClick={() => setSelectedId(payment.id)}>
                        Detail
                      </button>
                      {canCancelPayment(payment.status) && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          style={{ marginLeft: '0.5rem' }}
                          disabled={busyId === payment.id}
                          onClick={() => void onCancel(payment.id)}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedId && (
        <PaymentDetailDrawer client={client} paymentId={selectedId} onClose={() => setSelectedId(null)} />
      )}
    </>
  );
}