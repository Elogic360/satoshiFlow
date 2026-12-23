import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { formatFeeBps, formatFiatMinor, formatSats } from '../lib/format.js';
import { customerMustPayPlatformFee } from '../lib/terminal.js';

export interface AmountBreakdownProps {
  checkout: PublicCheckoutView;
}

export function AmountBreakdown({ checkout }: AmountBreakdownProps) {
  const { amounts, fee_bps: feeBps } = checkout;
  const fiatMerchant =
    amounts.fiat_amount_minor && amounts.fiat_currency
      ? formatFiatMinor(amounts.fiat_amount_minor, amounts.fiat_currency)
      : null;
  const feePercent = formatFeeBps(feeBps);
  const feeBilledToMerchant =
    BigInt(amounts.fee_sats) > 0n && !customerMustPayPlatformFee(checkout);
  const customerTotal = feeBilledToMerchant
    ? amounts.merchant_sats
    : amounts.total_sats;

  return (
    <div className="amount-breakdown" data-testid="amount-breakdown">
      <AmountRow label="Merchant amount" primary={formatSats(amounts.merchant_sats)} />
      <div className="amount-row amount-row--fee">
        <span className="amount-label">
          SatoshiFlow fee
          <span className="fee-bps">
            {feePercent} ({feeBps} bps)
          </span>
        </span>
        <span className="amount-value font-mono">{formatSats(amounts.fee_sats)} sats</span>
      </div>
      <div className="amount-row amount-row--total">
        <span className="amount-label">{feeBilledToMerchant ? 'Customer pays merchant' : 'Total due'}</span>
        <div className="amount-total">
          <div className="amount-value--total font-mono">{formatSats(customerTotal)} sats</div>
          {fiatMerchant ? (
            <div className="amount-fiat-hint">Merchant list price {fiatMerchant}</div>
          ) : null}
        </div>
      </div>
      {feeBilledToMerchant ? (
        <p className="amount-fiat-hint">
          Platform fee is billed to the merchant as a FeeObligation (MERCHANT_PAID_PERIODIC), not added to the customer total.
        </p>
      ) : null}
    </div>
  );
}

function AmountRow(props: { label: string; primary: string }) {
  return (
    <div className="amount-row">
      <span className="amount-label">{props.label}</span>
      <span className="amount-value font-mono">{props.primary} sats</span>
    </div>
  );
}