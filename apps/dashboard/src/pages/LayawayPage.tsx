import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatApiError } from '../api/client.js';
import type { FxPolicy, InstallmentPlan, InstallmentPlanStatus } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';

const FX_POLICIES: FxPolicy[] = ['FIXED_CRYPTO_TARGET', 'FIAT_PEGGED_DYNAMIC', 'STABLECOIN_1_TO_1'];
const STATUSES: Array<InstallmentPlanStatus | ''> = [
  '',
  'OPEN',
  'PARTIALLY_PAID',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
];

function progressPercent(plan: InstallmentPlan): number {
  const target = Number(plan.target_amount_minor);
  const paid = Number(plan.paid_minor);
  if (!Number.isFinite(target) || target <= 0) {
    return Math.min(100, Math.round(plan.progress_bps / 100));
  }
  return Math.max(0, Math.min(100, Math.round((paid / target) * 100)));
}

function checkoutUrlFromPayment(payment: unknown): string | null {
  if (!payment || typeof payment !== 'object') {
    return null;
  }
  const record = payment as Record<string, unknown>;
  const url = record['checkout_url'] ?? record['checkoutUrl'];
  return typeof url === 'string' && url.length > 0 ? url : null;
}

export function LayawayPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [plans, setPlans] = useState<InstallmentPlan[]>([]);
  const [statusFilter, setStatusFilter] = useState<InstallmentPlanStatus | ''>('');
  const [selected, setSelected] = useState<InstallmentPlan | null>(null);
  const [nextPaymentUrl, setNextPaymentUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [customerRef, setCustomerRef] = useState('');
  const [targetAmountMinor, setTargetAmountMinor] = useState('10000');
  const [currency, setCurrency] = useState('USD');
  const [fxPolicy, setFxPolicy] = useState<FxPolicy>('FIAT_PEGGED_DYNAMIC');
  const [targetMsat, setTargetMsat] = useState('');

  const load = useCallback(async () => {
    const result = await client.listInstallmentPlans(statusFilter ? { status: statusFilter } : {});
    setPlans(result.data);
  }, [client, statusFilter]);

  useEffect(() => {
    void (async () => {
      try {
        await load();
        setError(null);
      } catch (err) {
        setError(formatApiError(err));
      }
    })();
  }, [load]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    try {
      await client.createInstallmentPlan({
        customerRef: customerRef.trim(),
        targetAmountMinor: targetAmountMinor.trim(),
        currency: currency.trim().toUpperCase(),
        fxPolicy,
        ...(fxPolicy === 'FIXED_CRYPTO_TARGET' && targetMsat.trim()
          ? { targetMsat: targetMsat.trim() }
          : {}),
      });
      setCustomerRef('');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function openPlan(id: string) {
    try {
      const plan = await client.getInstallmentPlan(id);
      setSelected(plan);
      setNextPaymentUrl(null);
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onNextPayment(plan: InstallmentPlan) {
    setBusyId(plan.id);
    try {
      let result;
      try {
        result = await client.createInstallmentPayment(plan.id, { scheduledNext: true });
      } catch {
        const remaining = (BigInt(plan.target_amount_minor) - BigInt(plan.paid_minor || '0')).toString();
        result = await client.createInstallmentPayment(plan.id, {
          amountMinor: remaining === '0' ? plan.target_amount_minor : remaining,
        });
      }
      const url = checkoutUrlFromPayment(result.payment);
      setNextPaymentUrl(url);
      const refreshed = await client.getInstallmentPlan(plan.id);
      setSelected(refreshed);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCancel(id: string) {
    setBusyId(id);
    try {
      await client.cancelInstallmentPlan(id);
      await load();
      if (selected?.id === id) {
        setSelected(await client.getInstallmentPlan(id));
      }
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onExpire(id: string) {
    setBusyId(id);
    try {
      await client.expireInstallmentPlan(id);
      await load();
      if (selected?.id === id) {
        setSelected(await client.getInstallmentPlan(id));
      }
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Layaway</h2>
        <p>Pay Small Small instalment plans with progress, FX policy, partial history, and next payment links.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h3 className="section-title">Create instalment plan</h3>
        <form className="form-grid" onSubmit={(e) => void onCreate(e)}>
          <div className="form-field">
            <label htmlFor="layawayCustomer">Customer ref</label>
            <input
              id="layawayCustomer"
              required
              value={customerRef}
              onChange={(e) => setCustomerRef(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="targetAmountMinor">Target amount (minor units)</label>
            <input
              id="targetAmountMinor"
              required
              value={targetAmountMinor}
              onChange={(e) => setTargetAmountMinor(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="layawayCurrency">Currency</label>
            <input id="layawayCurrency" required value={currency} onChange={(e) => setCurrency(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="fxPolicy">FX policy</label>
            <select id="fxPolicy" value={fxPolicy} onChange={(e) => setFxPolicy(e.target.value as FxPolicy)}>
              {FX_POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {policy}
                </option>
              ))}
            </select>
          </div>
          {fxPolicy === 'FIXED_CRYPTO_TARGET' && (
            <div className="form-field">
              <label htmlFor="targetMsat">Target msat</label>
              <input id="targetMsat" required value={targetMsat} onChange={(e) => setTargetMsat(e.target.value)} />
            </div>
          )}
          <button type="submit" className="btn btn-primary">
            Create layaway plan
          </button>
        </form>
      </div>

      <div className="filters" style={{ marginTop: '1rem' }}>
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as InstallmentPlanStatus | '')}
          >
            {STATUSES.map((status) => (
              <option key={status || 'all'} value={status}>
                {status || 'All'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="card table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Progress</th>
              <th>FX policy</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {plans.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  No instalment plans yet.
                </td>
              </tr>
            ) : (
              plans.map((plan) => {
                const pct = progressPercent(plan);
                return (
                  <tr key={plan.id}>
                    <td>
                      {plan.customer_ref}
                      <div className="muted mono">{plan.id}</div>
                    </td>
                    <td>
                      <div className="progress-track" aria-label={`Paid ${pct}%`}>
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="muted mono">
                        {plan.paid_minor} / {plan.target_amount_minor} {plan.currency}
                      </div>
                    </td>
                    <td>
                      <StatusBadge label={plan.fx_policy} tone="info" />
                    </td>
                    <td>
                      <StatusBadge label={plan.status} />
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn btn-ghost" onClick={() => void openPlan(plan.id)}>
                        History
                      </button>
                      {(plan.status === 'OPEN' || plan.status === 'PARTIALLY_PAID') && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ marginLeft: '0.4rem' }}
                            disabled={busyId === plan.id}
                            onClick={() => void onNextPayment(plan)}
                          >
                            Next payment
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            style={{ marginLeft: '0.4rem' }}
                            disabled={busyId === plan.id}
                            onClick={() => void onCancel(plan.id)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ marginLeft: '0.4rem' }}
                            disabled={busyId === plan.id}
                            onClick={() => void onExpire(plan.id)}
                          >
                            Expire
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="card" style={{ marginTop: '1rem' }}>
          <h3 className="section-title">Partial payment history · {selected.customer_ref}</h3>
          {nextPaymentUrl && (
            <p>
              Next payment link:{' '}
              <a className="mono" href={nextPaymentUrl} target="_blank" rel="noreferrer">
                {nextPaymentUrl}
              </a>
            </p>
          )}
          {(selected.payments ?? []).length === 0 ? (
            <p className="muted">No partial payments recorded yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Amount</th>
                    <th>Settled</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(selected.payments ?? []).map((payment) => (
                    <tr key={payment.id}>
                      <td className="mono">{payment.payment_intent_id ?? payment.id}</td>
                      <td className="mono">
                        {payment.amount_minor ?? '—'} minor · {payment.amount_msat} msat
                      </td>
                      <td>{payment.settled ? 'yes' : 'pending'}</td>
                      <td className="muted">{new Date(payment.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
