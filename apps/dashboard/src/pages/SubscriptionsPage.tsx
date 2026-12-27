import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatApiError } from '../api/client.js';
import type {
  BillingInterval,
  BillingPlan,
  BillingPlanKind,
  Mandate,
  MandatePeriod,
  Subscription,
  SubscriptionStatus,
} from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { rememberMandateId, rememberedMandateIds } from '../lib/sessionCatalog.js';

const PLAN_KINDS: BillingPlanKind[] = ['RECURRING', 'ONE_TIME', 'METERED', 'LAYAWAY'];
const INTERVALS: BillingInterval[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const PERIODS: MandatePeriod[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const SUB_STATUSES: Array<SubscriptionStatus | ''> = [
  '',
  'ACTIVE',
  'TRIALING',
  'PAST_DUE',
  'PAUSED',
  'CANCELLED',
  'EXPIRED',
];

export function SubscriptionsPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [statusFilter, setStatusFilter] = useState<SubscriptionStatus | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [planName, setPlanName] = useState('');
  const [planKind, setPlanKind] = useState<BillingPlanKind>('RECURRING');
  const [planInterval, setPlanInterval] = useState<BillingInterval>('MONTHLY');
  const [planAmount, setPlanAmount] = useState('1999');
  const [planCurrency, setPlanCurrency] = useState('USD');
  const [graceDays, setGraceDays] = useState('7');

  const [subPlanId, setSubPlanId] = useState('');
  const [subCustomer, setSubCustomer] = useState('');
  const [subMandateId, setSubMandateId] = useState('');
  const [trialDays, setTrialDays] = useState('0');

  const [mandateCustomer, setMandateCustomer] = useState('');
  const [nwcUri, setNwcUri] = useState('');
  const [maxAmountMsat, setMaxAmountMsat] = useState('100000000');
  const [mandatePeriod, setMandatePeriod] = useState<MandatePeriod>('MONTHLY');

  const load = useCallback(async () => {
    const [planList, subList, mandateList] = await Promise.all([
      client.listPlans(),
      client.listSubscriptions(statusFilter ? { status: statusFilter } : {}),
      client.listMandates(),
    ]);
    setPlans(planList.data);
    setSubscriptions(subList.data);

    const known = new Map(mandateList.data.map((mandate) => [mandate.id, mandate]));
    const ids = new Set<string>([
      ...rememberedMandateIds(),
      ...subList.data.map((sub) => sub.mandate_id).filter((id): id is string => Boolean(id)),
    ]);
    for (const id of ids) {
      if (known.has(id)) {
        continue;
      }
      try {
        known.set(id, await client.getMandate(id));
      } catch {
        // Mandate may have been revoked or belong to another session.
      }
    }
    setMandates([...known.values()]);
    if (!subPlanId && planList.data[0]) {
      setSubPlanId(planList.data[0].id);
    }
  }, [client, statusFilter, subPlanId]);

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

  async function onCreatePlan(event: FormEvent) {
    event.preventDefault();
    try {
      await client.createPlan({
        name: planName.trim(),
        kind: planKind,
        amountMinor: planAmount.trim(),
        currency: planCurrency.trim().toUpperCase(),
        gracePeriodDays: Number(graceDays) || 0,
        ...(planKind === 'RECURRING' ? { interval: planInterval } : {}),
      });
      setPlanName('');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onCreateSubscription(event: FormEvent) {
    event.preventDefault();
    try {
      await client.createSubscription({
        planId: subPlanId,
        customerRef: subCustomer.trim(),
        trialDays: Number(trialDays) || 0,
        ...(subMandateId ? { mandateId: subMandateId } : {}),
      });
      setSubCustomer('');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onCreateMandate(event: FormEvent) {
    event.preventDefault();
    try {
      const created = await client.createMandate({
        customerRef: mandateCustomer.trim(),
        nwcUri: nwcUri.trim(),
        maxAmountMsat: maxAmountMsat.trim(),
        period: mandatePeriod,
      });
      rememberMandateId(created.id);
      setNwcUri('');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function runSubAction(id: string, action: 'pause' | 'resume' | 'cancel' | 'renew') {
    setBusyId(id);
    try {
      if (action === 'pause') {
        await client.pauseSubscription(id);
      } else if (action === 'resume') {
        await client.resumeSubscription(id);
      } else if (action === 'cancel') {
        await client.cancelSubscription(id);
      } else {
        await client.renewSubscription(id, { preview: false });
      }
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRevokeMandate(id: string) {
    setBusyId(id);
    try {
      await client.revokeMandate(id);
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
        <h2>Subscriptions</h2>
        <p>Billing plans, recurring subscriptions with dunning and grace, and NWC NIP-47 mandates.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h3 className="section-title">Billing plans</h3>
        <form className="form-grid" onSubmit={(e) => void onCreatePlan(e)}>
          <div className="form-field">
            <label htmlFor="planName">Plan name</label>
            <input id="planName" required value={planName} onChange={(e) => setPlanName(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="planKind">Kind</label>
            <select id="planKind" value={planKind} onChange={(e) => setPlanKind(e.target.value as BillingPlanKind)}>
              {PLAN_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </div>
          {planKind === 'RECURRING' && (
            <div className="form-field">
              <label htmlFor="planInterval">Interval</label>
              <select
                id="planInterval"
                value={planInterval}
                onChange={(e) => setPlanInterval(e.target.value as BillingInterval)}
              >
                {INTERVALS.map((interval) => (
                  <option key={interval} value={interval}>
                    {interval}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-field">
            <label htmlFor="planAmount">Amount (minor units)</label>
            <input id="planAmount" required value={planAmount} onChange={(e) => setPlanAmount(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="planCurrency">Currency</label>
            <input id="planCurrency" required value={planCurrency} onChange={(e) => setPlanCurrency(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="graceDays">Grace period (days)</label>
            <input id="graceDays" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            Create plan
          </button>
        </form>
        <div className="table-wrap" style={{ marginTop: '1rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Kind</th>
                <th>Amount</th>
                <th>Grace</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {plans.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No billing plans yet.
                  </td>
                </tr>
              ) : (
                plans.map((plan) => (
                  <tr key={plan.id}>
                    <td>
                      {plan.name}
                      <div className="muted mono">{plan.id}</div>
                    </td>
                    <td>
                      {plan.kind}
                      {plan.interval ? ` · ${plan.interval}` : ''}
                    </td>
                    <td className="mono">
                      {plan.amount_minor} {plan.currency}
                    </td>
                    <td>{plan.grace_period_days}d</td>
                    <td>{plan.active ? 'yes' : 'no'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Subscriptions</h3>
        <form className="form-grid" onSubmit={(e) => void onCreateSubscription(e)}>
          <div className="form-field">
            <label htmlFor="subPlanId">Plan</label>
            <select id="subPlanId" required value={subPlanId} onChange={(e) => setSubPlanId(e.target.value)}>
              <option value="">Select plan</option>
              {plans
                .filter((plan) => plan.kind === 'RECURRING')
                .map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="subCustomer">Customer ref</label>
            <input id="subCustomer" required value={subCustomer} onChange={(e) => setSubCustomer(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="subMandateId">Mandate ID (optional)</label>
            <input id="subMandateId" value={subMandateId} onChange={(e) => setSubMandateId(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="trialDays">Trial days</label>
            <input id="trialDays" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            Create subscription
          </button>
        </form>
        <div className="filters" style={{ marginTop: '1rem' }}>
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SubscriptionStatus | '')}
            >
              {SUB_STATUSES.map((status) => (
                <option key={status || 'all'} value={status}>
                  {status || 'All'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Status</th>
                <th>Dunning / grace</th>
                <th>Next billing</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {subscriptions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No subscriptions match this filter.
                  </td>
                </tr>
              ) : (
                subscriptions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      {sub.customer_ref}
                      <div className="muted mono">{sub.id}</div>
                    </td>
                    <td>
                      <StatusBadge label={sub.status} />
                    </td>
                    <td>
                      Attempt {sub.dunning_attempt_count}
                      <div className="muted">
                        Grace {sub.grace_ends_at ? new Date(sub.grace_ends_at).toLocaleString() : '—'}
                      </div>
                    </td>
                    <td className="muted">{new Date(sub.next_billing_at).toLocaleString()}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === sub.id}
                        onClick={() => void runSubAction(sub.id, 'renew')}
                      >
                        Trigger renewal
                      </button>
                      {sub.status === 'PAUSED' ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ marginLeft: '0.4rem' }}
                          disabled={busyId === sub.id}
                          onClick={() => void runSubAction(sub.id, 'resume')}
                        >
                          Resume
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ marginLeft: '0.4rem' }}
                          disabled={busyId === sub.id}
                          onClick={() => void runSubAction(sub.id, 'pause')}
                        >
                          Pause
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-danger"
                        style={{ marginLeft: '0.4rem' }}
                        disabled={busyId === sub.id}
                        onClick={() => void runSubAction(sub.id, 'cancel')}
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">NWC mandates</h3>
        <form className="form-grid" onSubmit={(e) => void onCreateMandate(e)}>
          <div className="form-field">
            <label htmlFor="mandateCustomer">Customer ref</label>
            <input
              id="mandateCustomer"
              required
              value={mandateCustomer}
              onChange={(e) => setMandateCustomer(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="nwcUri">NWC URI (stored once, never returned)</label>
            <input id="nwcUri" required value={nwcUri} onChange={(e) => setNwcUri(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="maxAmountMsat">Spend cap (msat)</label>
            <input
              id="maxAmountMsat"
              required
              value={maxAmountMsat}
              onChange={(e) => setMaxAmountMsat(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="mandatePeriod">Period</label>
            <select
              id="mandatePeriod"
              value={mandatePeriod}
              onChange={(e) => setMandatePeriod(e.target.value as MandatePeriod)}
            >
              {PERIODS.map((period) => (
                <option key={period} value={period}>
                  {period}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary">
            Create mandate
          </button>
        </form>
        <div className="table-wrap" style={{ marginTop: '1rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Cap / spent</th>
                <th>Period</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {mandates.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No mandates loaded. Create one or attach a mandate ID to a subscription.
                  </td>
                </tr>
              ) : (
                mandates.map((mandate) => (
                  <tr key={mandate.id}>
                    <td>
                      {mandate.customer_ref}
                      <div className="muted mono">{mandate.id}</div>
                    </td>
                    <td className="mono">
                      {mandate.spent_msat_in_period} / {mandate.max_amount_msat} msat
                    </td>
                    <td>{mandate.period}</td>
                    <td>
                      <StatusBadge label={mandate.status} />
                    </td>
                    <td>
                      {mandate.status !== 'REVOKED' && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={busyId === mandate.id}
                          onClick={() => void onRevokeMandate(mandate.id)}
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
