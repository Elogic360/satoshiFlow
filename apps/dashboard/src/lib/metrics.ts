import type { FeeObligation, PaymentResponse, PaymentStatus, ReconciliationRun } from '../api/types.js';

const SETTLED_STATUSES: ReadonlySet<PaymentStatus> = new Set(['PAID', 'ACCOUNTED']);

export interface PaymentStatusBreakdown {
  counts: Record<string, number>;
  total: number;
}

export interface OverviewMetrics {
  merchantDirectReceiptsSats: bigint;
  platformFeeObligationsSats: bigint;
  statusBreakdown: PaymentStatusBreakdown;
  reconciliation: ReconciliationRun | null;
}

export function computePaymentStatusBreakdown(payments: PaymentResponse[]): PaymentStatusBreakdown {
  const counts: Record<string, number> = {};
  for (const payment of payments) {
    counts[payment.status] = (counts[payment.status] ?? 0) + 1;
  }
  return { counts, total: payments.length };
}

export function sumMerchantReceiptsSats(payments: PaymentResponse[]): bigint {
  let total = 0n;
  for (const payment of payments) {
    if (!SETTLED_STATUSES.has(payment.status)) {
      continue;
    }
    total += BigInt(payment.fee_details.merchant_sats);
  }
  return total;
}

export function sumOpenFeeObligationsSats(obligations: FeeObligation[]): bigint {
  let total = 0n;
  for (const obligation of obligations) {
    if (obligation.status === 'OPEN' || obligation.status === 'INVOICED') {
      total += BigInt(obligation.amount_sats);
    }
  }
  return total;
}

export function buildOverviewMetrics(input: {
  payments: PaymentResponse[];
  feeObligations: FeeObligation[];
  reconciliation: ReconciliationRun | null;
}): OverviewMetrics {
  return {
    merchantDirectReceiptsSats: sumMerchantReceiptsSats(input.payments),
    platformFeeObligationsSats: sumOpenFeeObligationsSats(input.feeObligations),
    statusBreakdown: computePaymentStatusBreakdown(input.payments),
    reconciliation: input.reconciliation,
  };
}

export function formatSats(value: bigint): string {
  return `${value.toLocaleString('en-US')} sats`;
}