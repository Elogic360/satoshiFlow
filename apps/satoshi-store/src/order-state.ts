import type { OrderStatus } from './types.js';

/** Allowed store-local transitions (webhook-driven only). */
const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['PAYMENT_DETECTED', 'PAID', 'EXPIRED', 'UNDERPAID', 'FAILED'],
  PAYMENT_DETECTED: ['PAID', 'EXPIRED', 'UNDERPAID', 'FAILED'],
  PAID: [],
  EXPIRED: [],
  UNDERPAID: ['PAID', 'FAILED'],
  FAILED: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED[from].includes(to);
}

/**
 * Map verified SatoshiFlow webhook event types → store order status.
 * Never maps from query params or unsigned payloads.
 */
export function statusFromWebhookEvent(eventType: string): OrderStatus | null {
  switch (eventType) {
    case 'payment.payment_detected':
    case 'payment.partially_paid':
      return 'PAYMENT_DETECTED';
    case 'payment.paid':
    case 'payment.accounted':
      return 'PAID';
    case 'payment.expired':
      return 'EXPIRED';
    case 'payment.underpaid':
      return 'UNDERPAID';
    default:
      return null;
  }
}
