import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatApiError } from '../api/client.js';
import type { MicroCreditAccount } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { rememberMicroCreditAccountId, rememberedMicroCreditAccountIds } from '../lib/sessionCatalog.js';

export function MicrocreditsPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [accounts, setAccounts] = useState<MicroCreditAccount[]>([]);
  const [selected, setSelected] = useState<MicroCreditAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [topupInvoice, setTopupInvoice] = useState<string | null>(null);

  const [customerRef, setCustomerRef] = useState('');
  const [lookupId, setLookupId] = useState('');
  const [topupSats, setTopupSats] = useState('1000');
  const [debitMsats, setDebitMsats] = useState('1000');
  const [debitMemo, setDebitMemo] = useState('');

  const load = useCallback(async () => {
    const listed = await client.listMicroCreditAccounts();
    const known = new Map(listed.data.map((account) => [account.id, account]));
    for (const id of rememberedMicroCreditAccountIds()) {
      if (known.has(id)) {
        continue;
      }
      try {
        known.set(id, await client.getMicroCreditAccount(id));
      } catch {
        // Account may no longer be reachable.
      }
    }
    setAccounts([...known.values()]);
  }, [client]);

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
      const account = await client.createMicroCreditAccount({ customerRef: customerRef.trim() });
      rememberMicroCreditAccountId(account.id);
      setCustomerRef('');
      await load();
      setSelected(account);
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onLookup(event: FormEvent) {
    event.preventDefault();
    try {
      const account = await client.getMicroCreditAccount(lookupId.trim());
      rememberMicroCreditAccountId(account.id);
      setSelected(account);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function openAccount(id: string) {
    try {
      const account = await client.getMicroCreditAccount(id);
      setSelected(account);
      setTopupInvoice(null);
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onTopup(event: FormEvent) {
    event.preventDefault();
    if (!selected) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.createMicroCreditTopup(selected.id, { amountSats: topupSats.trim() });
      setTopupInvoice(result.payment.checkout_url ?? result.message);
      setSelected(await client.getMicroCreditAccount(selected.id));
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDebit(event: FormEvent) {
    event.preventDefault();
    if (!selected) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.debitMicroCredit(selected.id, {
        amountMsats: debitMsats.trim(),
        ...(debitMemo.trim() ? { memo: debitMemo.trim() } : {}),
      });
      setSelected(result.account.recent_entries ? result.account : await client.getMicroCreditAccount(selected.id));
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Micro-Credits</h2>
        <p>L402 prepaid accounts with msat/sats balances, top-ups, and usage debits.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h3 className="section-title">Create account</h3>
        <form className="form-grid" onSubmit={(e) => void onCreate(e)}>
          <div className="form-field">
            <label htmlFor="mcCustomer">Customer ref</label>
            <input id="mcCustomer" required value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            Create L402 account
          </button>
        </form>
        <form className="form-grid" style={{ marginTop: '1rem' }} onSubmit={(e) => void onLookup(e)}>
          <div className="form-field">
            <label htmlFor="mcLookup">Load account by ID</label>
            <input id="mcLookup" value={lookupId} onChange={(e) => setLookupId(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-ghost">
            Load account
          </button>
        </form>
      </div>

      <div className="card table-wrap" style={{ marginTop: '1rem' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Balance</th>
              <th>Credited / debited</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  No micro-credit accounts loaded. Create one or look up an account ID.
                </td>
              </tr>
            ) : (
              accounts.map((account) => (
                <tr key={account.id}>
                  <td>
                    {account.customer_ref}
                    <div className="muted mono">{account.id}</div>
                  </td>
                  <td className="mono">
                    {account.balance_sats} sats · {account.balance_msats} msat
                  </td>
                  <td className="mono">
                    {account.total_credited_msats} / {account.total_debited_msats} msat
                  </td>
                  <td>
                    <button type="button" className="btn btn-ghost" onClick={() => void openAccount(account.id)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="card" style={{ marginTop: '1rem' }}>
          <h3 className="section-title">
            {selected.customer_ref}{' '}
            <span className="muted mono">
              {selected.balance_sats} sats / {selected.balance_msats} msat
            </span>
          </h3>
          <form className="form-grid" onSubmit={(e) => void onTopup(e)}>
            <div className="form-field">
              <label htmlFor="topupSats">Top-up amount (sats)</label>
              <input id="topupSats" value={topupSats} onChange={(e) => setTopupSats(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Create top-up invoice
            </button>
          </form>
          {topupInvoice && (
            <p className="muted">
              Top-up:{' '}
              {topupInvoice.startsWith('http') ? (
                <a href={topupInvoice} target="_blank" rel="noreferrer">
                  {topupInvoice}
                </a>
              ) : (
                topupInvoice
              )}
            </p>
          )}
          <form className="form-grid" style={{ marginTop: '1rem' }} onSubmit={(e) => void onDebit(e)}>
            <div className="form-field">
              <label htmlFor="debitMsats">Usage debit (msats)</label>
              <input id="debitMsats" value={debitMsats} onChange={(e) => setDebitMsats(e.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="debitMemo">Memo</label>
              <input id="debitMemo" value={debitMemo} onChange={(e) => setDebitMemo(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-ghost" disabled={busy}>
              Record usage debit
            </button>
          </form>
          <h4>Recent entries</h4>
          {(selected.recent_entries ?? []).length === 0 ? (
            <p className="muted">No ledger entries on this account yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Direction</th>
                    <th>Amount</th>
                    <th>Memo</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(selected.recent_entries ?? []).map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <StatusBadge label={entry.direction} />
                      </td>
                      <td className="mono">{entry.amount_msats} msat</td>
                      <td>{entry.memo ?? '—'}</td>
                      <td className="muted">{new Date(entry.created_at).toLocaleString()}</td>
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
