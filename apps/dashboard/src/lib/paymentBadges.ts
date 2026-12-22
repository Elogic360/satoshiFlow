import type { PaymentResponse, PaymentStatus } from '../api/types.js';

export interface PaymentBadgeSet {
  merchant: string;
  fee: string;
  settlement: string;
}

type BadgeLabel = string;

export function derivePaymentBadges(payment: PaymentResponse): PaymentBadgeSet {
  const merchant: BadgeLabel = payment.merchant_payment_status ?? payment.status;
  let fee: BadgeLabel = payment.fee_payment_status ?? payment.status;
  const settlement: BadgeLabel = payment.settlement_status ?? payment.status;

  if (payment.fee_mode === 'MERCHANT_PAYS' && !payment.fee_payment_status) {
    fee =
      payment.status === 'PAID' || payment.status === 'ACCOUNTED' ? 'OBLIGATION' : payment.status;
  }

  const onchain = payment.payment_methods.onchain as Record<string, unknown> | null;
  if (
    !payment.fee_payment_status &&
    onchain &&
    typeof onchain['fee_obligation_id'] === 'string' &&
    onchain['fee_obligation_id']
  ) {
    fee = 'OBLIGATION';
  }

  const lightning = payment.payment_methods.lightning as Record<string, unknown> | null;
  if (
    !payment.fee_payment_status &&
    lightning &&
    typeof lightning['fee_obligation_id'] === 'string' &&
    lightning['fee_obligation_id']
  ) {
    fee = 'OBLIGATION';
  }

  return { merchant, fee, settlement };
}

export function canCancelPayment(status: PaymentStatus): boolean {
  return (
    status === 'CREATED' ||
    status === 'QUOTED' ||
    status === 'PAYMENT_READY' ||
    status === 'PAYMENT_DETECTED'
  );
}