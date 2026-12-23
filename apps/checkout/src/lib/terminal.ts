import type { PublicCheckoutView } from '@satoshiflow/sdk-js';

export type TerminalKind =
  | 'PAID'
  | 'FEE_PENDING'
  | 'UNDERPAID'
  | 'OVERPAID'
  | 'EXPIRED'
  | 'CANCELLED';

const MERCHANT_SETTLED = new Set(['SETTLED', 'CONFIRMED', 'PAID']);
const FEE_SETTLED = new Set(['SETTLED', 'PAID', 'NOT_APPLICABLE']);

export function isMerchantSettled(view: PublicCheckoutView): boolean {
  return MERCHANT_SETTLED.has(view.merchant_payment_status);
}

export function isFeeSettled(view: PublicCheckoutView): boolean {
  return FEE_SETTLED.has(view.fee_payment_status);
}

export function customerMustPayPlatformFee(view: PublicCheckoutView): boolean {
  const lightningDual =
    view.orchestration !== 'ONCHAIN' &&
    (view.lightning?.mode === 'CUSTOMER_DUAL_INVOICE' ||
      view.lightning?.independent_invoices === 2 ||
      view.lightning_fee_strategy === 'CUSTOMER_DUAL_INVOICE' ||
      view.lightning_fee_strategy === 'TWO_STEP_CUSTOMER');
  if (lightningDual) {
    return BigInt(view.amounts.fee_sats) > 0n;
  }
  if (view.fee_payment_status === 'FEE_OBLIGATION_RECORDED') {
    return false;
  }
  return view.plan_kind === 'DUAL_OUTPUT';
}

export function isFeePendingState(view: PublicCheckoutView): boolean {
  const feeSats = BigInt(view.amounts.fee_sats);
  if (feeSats === 0n) {
    return false;
  }
  if (!customerMustPayPlatformFee(view)) {
    return false;
  }
  return isMerchantSettled(view) && !isFeeSettled(view);
}

/**
 * When non-null, the checkout has reached a terminal UX state (success, failure, or fee follow-up).
 */
function matchesLifecycleStatus(view: PublicCheckoutView, label: string): boolean {
  return view.status === label || view.settlement_status === label;
}

export function resolveTerminalKind(view: PublicCheckoutView): TerminalKind | null {
  const { status } = view;
  if (status === 'FAILED') {
    return 'CANCELLED';
  }
  if (status === 'EXPIRED' || matchesLifecycleStatus(view, 'EXPIRED')) {
    return 'EXPIRED';
  }
  if (status === 'UNDERPAID' || matchesLifecycleStatus(view, 'UNDERPAID')) {
    return 'UNDERPAID';
  }
  if (matchesLifecycleStatus(view, 'OVERPAID')) {
    return 'OVERPAID';
  }
  if (status === 'PAID' || status === 'ACCOUNTED') {
    if (isFeePendingState(view)) {
      return 'FEE_PENDING';
    }
    return 'PAID';
  }
  if (isFeePendingState(view)) {
    return 'FEE_PENDING';
  }
  return null;
}