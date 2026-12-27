import { useEffect, useState } from 'react';
import { DashboardApiClient, formatApiError } from '../api/client.js';
import type { FeeObligation, PaymentResponse, ReconciliationRun } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { BusinessSwitcher } from '../components/BusinessSwitcher.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { buildOverviewMetrics, formatSats } from '../lib/metrics.js';

export function OverviewPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [apiKeyId, setApiKeyId] = useState('');
  const [payments, setPayments] = useState<PaymentResponse[]>([]);
  const [feeObligations, setFeeObligations] = useState<FeeObligation[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const paymentQuery = apiKeyId ? { limit: 100, apiKeyId } : { limit: 100 };
        const feeQuery = apiKeyId ? { apiKeyId } : {};
        const [paymentList, fees] = await Promise.all([
          client.listPayments(paymentQuery),
          client.listFeeObligations(feeQuery),
        ]);
        if (cancelled) {
          return;
        }
        setPayments(paymentList.data);
        setFeeObligations(fees.data);

        const lastRunId = DashboardApiClient.getLastReconciliationRunId();
        if (lastRunId) {
          try {
            const run = await client.getReconciliationRun(lastRunId);
            if (!cancelled) {
              setReconciliation(run);
            }
          } catch {
            if (!cancelled) {
              setReconciliation(null);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(formatApiError(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, apiKeyId]);

  const metrics = buildOverviewMetrics({ payments, feeObligations, reconciliation });

  return (
    <>
      <header className="page-header">
        <h2>Dashboard Overview</h2>
        <p>Merchant direct receipts, platform fee obligations, and payment health from live API data.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <BusinessSwitcher value={apiKeyId} onChange={setApiKeyId} />

      <div className="metric-grid">
        <div className="card">
          <div className="metric-label">Merchant Direct Receipts</div>
          <div className="metric-value emerald">{formatSats(metrics.merchantDirectReceiptsSats)}</div>
          <p className="muted">Settled merchant_sats (PAID / ACCOUNTED)</p>
        </div>
        <div className="card">
          <div className="metric-label">Platform Fee Obligations</div>
          <div className="metric-value amber">{formatSats(metrics.platformFeeObligationsSats)}</div>
          <p className="muted">Open + invoiced obligations</p>
        </div>
        <div className="card">
          <div className="metric-label">Payments tracked</div>
          <div className="metric-value">{metrics.statusBreakdown.total}</div>
          <p className="muted">Latest page (up to 100)</p>
        </div>
        <div className="card">
          <div className="metric-label">Reconciliation</div>
          {metrics.reconciliation ? (
            <>
              <div className="metric-value emerald">{metrics.reconciliation.status}</div>
              <p className="muted mono">{metrics.reconciliation.id}</p>
            </>
          ) : (
            <>
              <div className="metric-value">—</div>
              <p className="muted">Create a run on Ledger & Reconciliation</p>
            </>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Payment status breakdown</h3>
        {Object.keys(metrics.statusBreakdown.counts).length === 0 ? (
          <p className="muted">No payments yet.</p>
        ) : (
          <div className="badge-row">
            {Object.entries(metrics.statusBreakdown.counts).map(([status, count]) => (
              <span key={status}>
                <StatusBadge label={status} /> <span className="muted">×{count}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </>
  );
}