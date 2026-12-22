import type { PaymentStatus } from './enums.js';
import { InvalidStateTransitionError } from './errors.js';

/**
 * High-level allowed transitions from PAYMENT_STATE_MACHINES.md.
 * Rail-specific nuance is enforced by later payment modules.
 */
export const ALLOWED_PAYMENT_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> =
  {
    CREATED: ['QUOTED', 'EXPIRED', 'FAILED'],
    QUOTED: ['PAYMENT_READY', 'EXPIRED', 'FAILED'],
    PAYMENT_READY: [
      'PAYMENT_DETECTED',
      'PARTIALLY_PAID',
      'PAID',
      'EXPIRED',
      'FAILED',
      'UNDERPAID',
    ],
    PAYMENT_DETECTED: [
      'CONFIRMING',
      'PARTIALLY_PAID',
      'PAID',
      'REPLACED',
      'FAILED',
      'UNDERPAID',
      'EXPIRED',
    ],
    CONFIRMING: ['PAID', 'PARTIALLY_PAID', 'REPLACED', 'FAILED', 'UNDERPAID'],
    PARTIALLY_PAID: ['PAID', 'EXPIRED', 'FAILED', 'UNDERPAID'],
    PAID: ['ACCOUNTED'],
    ACCOUNTED: [],
    UNDERPAID: ['PAYMENT_DETECTED', 'PARTIALLY_PAID', 'PAID', 'EXPIRED', 'FAILED'],
    EXPIRED: [],
    FAILED: [],
    REPLACED: ['PAYMENT_DETECTED', 'FAILED'],
  };

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return ALLOWED_PAYMENT_TRANSITIONS[from].includes(to);
}

export function assertPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransitionPayment(from, to)) {
    throw new InvalidStateTransitionError(`Illegal payment transition ${from} → ${to}`, {
      from,
      to,
    });
  }
}
