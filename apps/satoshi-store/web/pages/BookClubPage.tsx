import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SubscriptionStatusBadge } from '../components/SubscriptionStatusBadge.js';
import {
  fetchBookClubMembership,
  renewBookClubMembership,
  subscribeBookClub,
} from '../api.js';

export function BookClubPage() {
  const [email, setEmail] = useState('');
  const [nwcUri, setNwcUri] = useState('');
  const [membershipId, setMembershipId] = useState<string | null>(
    () => localStorage.getItem('satoshi-store-book-club-id'),
  );
  const [membership, setMembership] = useState<Awaited<
    ReturnType<typeof fetchBookClubMembership>
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!membershipId) {
      return;
    }
    fetchBookClubMembership(membershipId)
      .then(setMembership)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load membership');
      });
  }, [membershipId]);

  return (
    <section className="panel showcase">
      <p className="muted" style={{ marginTop: 0 }}>
        Phase 11 showcase · recurring subscription
      </p>
      <h1>Satoshi Book Club</h1>
      <p>
        Monthly curated picks. Link an optional NWC spending mandate for auto-renewal, or fall back to
        Lightning invoices when the wallet is offline. Mandate URIs are sent once to SatoshiFlow and
        never echoed back.
      </p>

      {membership && (
        <div className="showcase-card">
          <div className="showcase-card__row">
            <strong>Live status</strong>
            <SubscriptionStatusBadge status={membership.status} />
          </div>
          <p className="muted">
            Subscription <code>{membership.subscriptionId}</code>
            {membership.mandateId ? (
              <>
                {' '}
                · Mandate <code>{membership.mandateId}</code>
              </>
            ) : (
              ' · Invoice fallback'
            )}
          </p>
          {membership.lastCheckoutUrl && (
            <p>
              <a className="btn btn--primary" href={membership.lastCheckoutUrl} target="_blank" rel="noreferrer">
                Open renewal checkout
              </a>
            </p>
          )}
        </div>
      )}

      {!membershipId && (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const created = await subscribeBookClub({
                ...(email.trim() ? { customerEmail: email.trim() } : {}),
                ...(nwcUri.trim() ? { nwcUri: nwcUri.trim() } : {}),
              });
              localStorage.setItem('satoshi-store-book-club-id', created.id);
              setMembershipId(created.id);
              setMembership(created);
            } catch (err: unknown) {
              setError(err instanceof Error ? err.message : 'Subscribe failed');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Email (optional)
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <label>
            NWC URI (optional, never stored in browser after submit)
            <input
              value={nwcUri}
              onChange={(e) => setNwcUri(e.target.value)}
              placeholder="nostr+walletconnect://…"
              autoComplete="off"
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Creating…' : 'Join Book Club'}
          </button>
        </form>
      )}

      {membershipId && (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const renewed = await renewBookClubMembership(membershipId);
                setMembership(renewed);
              } catch (err: unknown) {
                setError(err instanceof Error ? err.message : 'Renew failed');
              } finally {
                setBusy(false);
              }
            }}
          >
            Trigger invoice renewal
          </button>
          <Link className="btn btn--ghost" to="/">
            Catalogue
          </Link>
        </div>
      )}

      {error && <p className="error">{error}</p>}
    </section>
  );
}