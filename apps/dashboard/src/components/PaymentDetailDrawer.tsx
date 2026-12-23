import { useEffect, useState } from 'react';
import type { DashboardApiClient } from '../api/client.js';
import { formatApiError } from '../api/client.js';
import type { LightningPaymentDetails, PaymentResponse } from '../api/types.js';
import { derivePaymentBadges } from '../lib/paymentBadges.js';
import { StatusBadge, ensureBadgeStyles } from './StatusBadge.js';

interface PaymentDetailDrawerProps {
  client: DashboardApiClient;
  paymentId: string;
  onClose: () => void;
}

function formatOutpoint(txid: string | null | undefined, vout: number | null | undefined): string | null {
  if (!txid) {
    return null;
  }
  if (vout === null || vout === undefined) {
    return txid;
  }
  return `${txid}:${vout}`;
}

export function PaymentDetailDrawer(props: PaymentDetailDrawerProps) {
  ensureBadgeStyles();
  const [payment, setPayment] = useState<PaymentResponse | null>(null);
  const [lightning, setLightning] = useState<LightningPaymentDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const detail = await props.client.getPayment(props.paymentId);
        if (cancelled) {
          return;
        }
        setPayment(detail);
        if (detail.rail === 'LIGHTNING' || detail.rail === 'AUTO') {
          try {
            const ln = await props.client.getPaymentLightning(props.paymentId);
            if (!cancelled) {
              setLightning(ln);
            }
          } catch {
            if (!cancelled) {
              setLightning(null);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(formatApiError(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.client, props.paymentId]);

  const badges = payment ? derivePaymentBadges(payment) : null;
  const onchain = payment?.payment_methods.onchain as Record<string, unknown> | null | undefined;

  const bitcoinProof =
    onchain && typeof onchain['txid'] === 'string'
      ? formatOutpoint(
          onchain['txid'],
          typeof onchain['merchant_vout'] === 'number' ? onchain['merchant_vout'] : null,
        )
      : null;
  const feeOutpoint =
    onchain && typeof onchain['txid'] === 'string'
      ? formatOutpoint(onchain['txid'], typeof onchain['fee_vout'] === 'number' ? onchain['fee_vout'] : null)
      : null;

  const merchantRHash =
    lightning?.merchant.payment_hash ??
    (typeof onchain?.['merchant_payment_hash'] === 'string' ? onchain['merchant_payment_hash'] : null);
  const feeRHash =
    lightning?.fee.payment_hash ??
    (typeof onchain?.['fee_payment_hash'] === 'string' ? onchain['fee_payment_hash'] : null);

  return (
    <div className="drawer-backdrop" role="presentation" onClick={props.onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-label="Payment detail"
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <DrawerHeader paymentId={props.paymentId} onClose={props.onClose} />

        {loading && <p className="muted">Loading payment…</p>}
        {error && <div className="alert alert-error">{error}</div>}

        {payment && badges && (
          <div className="stack">
            <div className="badge-row">
              <StatusBadge label={`Merchant ${badges.merchant}`} />
              <StatusBadge label={`Fee ${badges.fee}`} />
              <StatusBadge label={`Settlement ${badges.settlement}`} />
            </div>

            <div className="card">
              <h4 className="section-title">Amounts</h4>
              <p className="mono">
                Merchant {payment.fee_details.merchant_sats} sats · Fee {payment.fee_details.fee_sats}{' '}
                sats · Total {payment.fee_details.total_sats} sats
              </p>
              <p className="muted">
                Rail {payment.rail} · Fee mode {payment.fee_mode} · Strategy {payment.lightning_fee_strategy}
              </p>
            </div>

            <div className="card">
              <h4 className="section-title">Node proofs</h4>
              <ul className="mono stack">
                <li>
                  Bitcoin merchant outpoint: {bitcoinProof ?? '—'}
                </li>
                <li>
                  Bitcoin fee outpoint: {feeOutpoint ?? '—'}
                </li>
                <li>
                  Lightning merchant r_hash: {merchantRHash ?? '—'}
                </li>
                <li>
                  Lightning fee r_hash: {feeRHash ?? '—'}
                </li>
              </ul>
            </div>

            {payment.checkout_url && (
              <p className="muted">
                Checkout:{' '}
                <a href={payment.checkout_url} target="_blank" rel="noreferrer">
                  {payment.checkout_url}
                </a>
              </p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function DrawerHeader(props: { paymentId: string; onClose: () => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
      <div>
        <h3>Payment</h3>
        <p className="mono muted">{props.paymentId}</p>
      </div>
      <button type="button" className="btn btn-ghost" onClick={props.onClose}>
        Close
      </button>
    </div>
  );
}