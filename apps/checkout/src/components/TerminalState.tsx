import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import type { TerminalKind } from '../lib/terminal.js';
import { shortenToken } from '../lib/format.js';

export interface TerminalStateProps {
  kind: TerminalKind;
  checkout: PublicCheckoutView;
}

export function TerminalState({ kind, checkout }: TerminalStateProps) {
  const { proofs, return_url: returnUrl } = checkout;

  return (
    <section className={`terminal terminal--${kind.toLowerCase()}`} data-testid="terminal-state">
      <header className="terminal__header">
        <h2 className="terminal__title">{titleFor(kind)}</h2>
        <p className="terminal__subtitle">{subtitleFor(kind)}</p>
      </header>

      {kind === 'PAID' ? (
        <div className="terminal__proofs" data-testid="payment-proofs">
          <ProofRow label="Bitcoin txid" value={proofs.bitcoin_txid} />
          <ProofRow label="Merchant outpoint" value={proofs.bitcoin_merchant_outpoint} />
          <ProofRow label="Fee outpoint" value={proofs.bitcoin_fee_outpoint} />
          <ProofRow label="LN merchant r-hash" value={proofs.lightning_merchant_r_hash} />
          <ProofRow label="LN fee r-hash" value={proofs.lightning_fee_r_hash} />
        </div>
      ) : null}

      {kind === 'FEE_PENDING' ? (
        <p className="terminal__hint">
          The merchant portion is settled. Complete the separate SatoshiFlow fee payment when prompted
          below — independent invoices/outputs are never combined into one customer tap.
        </p>
      ) : null}

      {returnUrl && (kind === 'PAID' || kind === 'FEE_PENDING') ? (
        <a className="btn btn--primary terminal__return" href={returnUrl}>
          Return to merchant
        </a>
      ) : null}
    </section>
  );
}

function titleFor(kind: TerminalKind): string {
  switch (kind) {
    case 'PAID':
      return 'Payment complete';
    case 'FEE_PENDING':
      return 'Merchant paid — fee pending';
    case 'UNDERPAID':
      return 'Underpaid';
    case 'OVERPAID':
      return 'Overpaid';
    case 'EXPIRED':
      return 'Checkout expired';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return kind;
  }
}

function subtitleFor(kind: TerminalKind): string {
  switch (kind) {
    case 'PAID':
      return 'Both merchant and platform amounts are settled. Keep the proofs below for your records.';
    case 'FEE_PENDING':
      return 'Merchant funds are confirmed; SatoshiFlow still awaits the platform fee.';
    case 'UNDERPAID':
      return 'The payment detected on-chain or Lightning was below the quoted amount.';
    case 'OVERPAID':
      return 'You sent more than requested. Contact the merchant for a refund of the surplus.';
    case 'EXPIRED':
      return 'This checkout window has closed. Request a new invoice from the merchant.';
    case 'CANCELLED':
      return 'This payment could not be completed and was cancelled.';
    default:
      return '';
  }
}

function ProofRow(props: { label: string; value: string | null }) {
  if (!props.value) {
    return null;
  }
  return (
    <div className="proof-row">
      <span className="proof-row__label">{props.label}</span>
      <code className="proof-row__value" title={props.value}>
        {shortenToken(props.value, 12, 12)}
      </code>
    </div>
  );
}