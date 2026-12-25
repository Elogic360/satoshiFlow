import type { NwcBudgetCheckInput, NwcBudgetCheckResult } from './types.js';

/**
 * Local pre-flight mandate budget / status check before invoking pay_invoice.
 */
export function checkNwcMandateBudget(input: NwcBudgetCheckInput): NwcBudgetCheckResult {
  const now = input.now ?? new Date();

  if (input.status === 'REVOKED') {
    return { allowed: false, errorCode: 'MANDATE_REVOKED' };
  }
  if (input.status === 'PAUSED') {
    return { allowed: false, errorCode: 'MANDATE_PAUSED' };
  }
  if (input.status === 'EXPIRED') {
    return { allowed: false, errorCode: 'MANDATE_EXPIRED' };
  }
  if (input.expiresAt && input.expiresAt.getTime() <= now.getTime()) {
    return { allowed: false, errorCode: 'MANDATE_EXPIRED' };
  }
  if (input.invoiceAmountMsat <= 0n) {
    return { allowed: false, errorCode: 'PAYMENT_FAILED' };
  }

  const remaining = input.maxAmountMsat - input.spentMsatInPeriod;
  if (remaining < input.invoiceAmountMsat) {
    return {
      allowed: false,
      errorCode: 'BUDGET_EXCEEDED',
      remainingMsat: remaining < 0n ? 0n : remaining,
    };
  }

  return {
    allowed: true,
    remainingMsat: remaining - input.invoiceAmountMsat,
  };
}
