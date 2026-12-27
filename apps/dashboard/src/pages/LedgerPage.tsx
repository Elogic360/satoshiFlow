import { useEffect, useState, type ReactNode } from 'react';
import { DashboardApiClient, formatApiError } from '../api/client.js';
import type {
  FeeObligation,
  LedgerEntry,
  ReconciliationByApiKeyRow,
  ReconciliationRun,
} from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { BusinessSwitcher } from '../components/BusinessSwitcher.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { classifyLedgerEntry, custodyLabel } from '../lib/custody.js';

export function LedgerPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [apiKeyId, setApiKeyId] = useState('');
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [obligations, setObligations] = useState<FeeObligation[]>([]);
  const [reconRun, setReconRun] = useState<ReconciliationRun | null>(null);
  const [byApiKey, setByApiKey] = useState<ReconciliationByApiKeyRow[]>([]);
  const [byApiKeyLoading, setByApiKeyLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settleInvoice, setSettleInvoice] = useState<Record<string, string>>({});
  const [busyObligation, setBusyObligation] = useState<string | null>(null);

  async function refresh() {
    const ledgerQuery = apiKeyId ? { limit: 100, apiKeyId } : { limit: 100 };
    const feeQuery = apiKeyId ? { apiKeyId } : {};
    const [ledger, fees] = await Promise.all([
      client.listLedgerEntries(ledgerQuery),
      client.listFeeObligations(feeQuery),
    ]);
    setEntries(ledger.data);
    setObligations(fees.data);
  }

  useEffect(() => {
    void (async () => {
      try {
        await refresh();
        const lastId = DashboardApiClient.getLastReconciliationRunId();
        if (lastId) {
          const run = await client.getReconciliationRun(lastId);
          setReconRun(run);
        }
      } catch (err) {
        setError(formatApiError(err));
      }
    })();
  }, [client, apiKeyId]);

  useEffect(() => {
    let cancelled = false;
    setByApiKeyLoading(true);
    void (async () => {
      try {
        const result = await client.getReconciliationByApiKey(apiKeyId ? { apiKeyId } : {});
        if (!cancelled) {
          setByApiKey(result.data);
        }
      } catch {
        if (!cancelled) {
          setByApiKey([]);
        }
      } finally {
        if (!cancelled) {
          setByApiKeyLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, apiKeyId]);

  async function onSettle(id: string) {
    setBusyObligation(id);
    try {
      const result = await client.settleFeeObligation(id, {});
      setSettleInvoice((prev) => ({ ...prev, [id]: result.payment_request }));
      await refresh();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyObligation(null);
    }
  }

  async function onCreateReconRun() {
    try {
      const run = await client.createReconciliationRun({});
      DashboardApiClient.setLastReconciliationRunId(run.id);
      setReconRun(run);
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Ledger & Reconciliation</h2>
        <p>Read-only journal with merchant vs platform fee separation, obligations, and reconciliation runs.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <BusinessSwitcher value={apiKeyId} onChange={setApiKeyId} />

      <div className="card">
        <h3 className="section-title">Journal entries</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Custody</th>
                <th>Journal</th>
                <th>Description</th>
                <th>Lines</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No ledger entries.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => {
                  const bucket = classifyLedgerEntry(entry);
                  return (
                    <tr key={entry.id} className={bucket === 'merchant' ? 'custody-merchant' : bucket === 'platform_fee' ? 'custody-fee' : ''}>
                      <td>{custodyLabel(bucket)}</td>
                      <td className="mono">{entry.journal_code}</td>
                      <td>{entry.description ?? '—'}</td>
                      <td className="mono">
                        {entry.lines
                          .map((line) => `${line.direction} ${line.account_code} ${line.amount_sats}`)
                          .join('; ')}
                      </td>
                      <td className="muted">{new Date(entry.created_at).toLocaleString()}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Fee obligations</h3>
        <ObligationsTable
          obligations={obligations}
          busyObligation={busyObligation}
          settleInvoice={settleInvoice}
          onSettle={(id: string) => void onSettle(id)}
        />
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Per-Business Reconciliation Breakdown</h3>
        {byApiKeyLoading ? (
          <p className="muted">Loading per-business reconciliation…</p>
        ) : byApiKey.length === 0 ? (
          <p className="muted">No per-business reconciliation rows yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Prefix</th>
                  <th>Payments</th>
                  <th>Settled merchant msat</th>
                  <th>Fee obligation msat</th>
                  <th>Settled fee msat</th>
                  <th>Discrepancy msat</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {byApiKey.map((row, index) => (
                  <tr key={row.api_key_id ?? `row-${index}`}>
                    <td>{row.business_name || row.label || 'Unassigned'}</td>
                    <td className="mono">{row.prefix ?? '—'}</td>
                    <td>{row.payment_count}</td>
                    <td className="mono">{row.settled_merchant_msat}</td>
                    <td className="mono">{row.fee_obligation_msat}</td>
                    <td className="mono">{row.settled_fee_msat}</td>
                    <td className="mono">{row.discrepancy_msat}</td>
                    <td>
                      <StatusBadge label={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Reconciliation runs
          </h3>
          <button type="button" className="btn btn-primary" onClick={() => void onCreateReconRun()}>
            Create run
          </button>
        </div>
        {!reconRun ? (
          <p className="muted">No reconciliation run loaded yet.</p>
        ) : (
          <div className="stack" style={{ marginTop: '0.75rem' }}>
            <p className="mono">
              {reconRun.id} · <StatusBadge label={reconRun.status} />
            </p>
            <pre className="code-block">{JSON.stringify(reconRun.summary, null, 2)}</pre>
            {reconRun.discrepancies.length > 0 && (
              <>
                <h4>Discrepancies</h4>
                <pre className="code-block">{JSON.stringify(reconRun.discrepancies, null, 2)}</pre>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function ObligationsTable(props: {
  obligations: FeeObligation[];
  busyObligation: string | null;
  settleInvoice: Record<string, string>;
  onSettle: (id: string) => void;
}) {
  if (props.obligations.length === 0) {
    return <p className="muted">No fee obligations.</p>;
  }
  return (
    <ObligationsTableShell>
      {props.obligations.map((obligation) => (
        <tr key={obligation.id}>
          <td className="mono">{obligation.id}</td>
          <td className="mono">{obligation.amount_sats}</td>
          <td>
            <StatusBadge label={obligation.status} />
          </td>
          <td>{obligation.reason}</td>
          <td>
            {(obligation.status === 'OPEN' || obligation.status === 'INVOICED') && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={props.busyObligation === obligation.id}
                onClick={() => props.onSettle(obligation.id)}
              >
                Settle invoice
              </button>
            )}
            {props.settleInvoice[obligation.id] && (
              <div className="code-block" style={{ marginTop: '0.5rem' }}>
                {props.settleInvoice[obligation.id]}
              </div>
            )}
          </td>
        </tr>
      ))}
    </ObligationsTableShell>
  );
}

function ObligationsTableShell(props: { children: ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Amount</th>
            <th>Status</th>
            <th>Reason</th>
            <th>Settle</th>
          </tr>
        </thead>
        <tbody>{props.children}</tbody>
      </table>
    </div>
  );
}