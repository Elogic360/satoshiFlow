import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchLayaway, payLayawayPartial, startLayaway } from '../api.js';

const PARTIALS = [1, 3, 5] as const;

export function LayawayPage() {
  const [params] = useSearchParams();
  const sku = params.get('sku') ?? 'layaway-small-book';
  const [layawayId, setLayawayId] = useState<string | null>(
    () => localStorage.getItem(`satoshi-store-layaway-${sku}`),
  );
  const [layaway, setLayaway] = useState<Awaited<ReturnType<typeof fetchLayaway>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!layawayId) {
      return;
    }
    fetchLayaway(layawayId)
      .then(setLayaway)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load layaway');
      });
  }, [layawayId]);

  const progressPct = layaway ? Math.min(100, layaway.progressBps / 100) : 0;

  return (
    <section className="panel showcase">
      <p className="muted" style={{ marginTop: 0 }}>
        Pay Small, Small · arbitrary partials
      </p>
      <h1>Layaway progress</h1>
      <p>
        Fund a $10 book with any partial amount. SatoshiFlow tracks verified{' '}
        <code>paid_minor</code> vs target and emits <code>installment_plan.completed</code> when
        funded.
      </p>

      {!layawayId && (
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const created = await startLayaway({ sku });
              localStorage.setItem(`satoshi-store-layaway-${sku}`, created.id);
              setLayawayId(created.id);
              setLayaway(created);
            } catch (err: unknown) {
              setError(err instanceof Error ? err.message : 'Could not start layaway');
            } finally {
              setBusy(false);
            }
          }}
        >
          Start layaway
        </button>
      )}

      {layaway && (
        <div className="showcase-card">
          <div className="showcase-card__row">
            <span className="fx-badge">{layaway.fxPolicy.replace(/_/g, ' ')}</span>
            <span className={`live-badge live-badge--${layaway.unlocked ? 'good' : 'warn'}`}>
              {layaway.unlocked ? 'Unlocked' : layaway.status}
            </span>
          </div>
          <div className="progress">
            <div className="progress__bar" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="muted">
            ${(Number(layaway.paidMinor) / 100).toFixed(2)} / $
            {(Number(layaway.targetAmountMinor) / 100).toFixed(2)} · {layaway.progressBps / 100}%
          </p>
          {!layaway.unlocked && (
            <div className="btn-row">
              {PARTIALS.map((usd) => (
                <button
                  key={usd}
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (!layawayId) {
                      return;
                    }
                    setBusy(true);
                    setError(null);
                    try {
                      const result = await payLayawayPartial(layawayId, usd);
                      setLayaway(result.layaway);
                      window.open(result.checkoutUrl, '_blank', 'noopener,noreferrer');
                    } catch (err: unknown) {
                      setError(err instanceof Error ? err.message : 'Partial pay failed');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Pay ${usd}
                </button>
              ))}
            </div>
          )}
          {layaway.lastCheckoutUrl && !layaway.unlocked && (
            <p>
              <a href={layaway.lastCheckoutUrl} target="_blank" rel="noreferrer">
                Latest checkout link
              </a>
            </p>
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      <Link className="btn btn--ghost" to="/">
        Catalogue
      </Link>
    </section>
  );
}