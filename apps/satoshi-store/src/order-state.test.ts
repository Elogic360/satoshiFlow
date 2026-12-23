import { describe, expect, it } from 'vitest';
import { canTransitionOrder, statusFromWebhookEvent } from './order-state.js';

describe('order state machine', () => {
  it('allows pending → detected → paid', () => {
    expect(canTransitionOrder('PENDING_PAYMENT', 'PAYMENT_DETECTED')).toBe(true);
    expect(canTransitionOrder('PAYMENT_DETECTED', 'PAID')).toBe(true);
    expect(canTransitionOrder('PENDING_PAYMENT', 'PAID')).toBe(true);
  });

  it('blocks paid → pending and other illegal jumps', () => {
    expect(canTransitionOrder('PAID', 'PENDING_PAYMENT')).toBe(false);
    expect(canTransitionOrder('EXPIRED', 'PAID')).toBe(false);
    expect(canTransitionOrder('FAILED', 'PAYMENT_DETECTED')).toBe(false);
  });

  it('maps webhook event types to store statuses', () => {
    expect(statusFromWebhookEvent('payment.payment_detected')).toBe('PAYMENT_DETECTED');
    expect(statusFromWebhookEvent('payment.paid')).toBe('PAID');
    expect(statusFromWebhookEvent('payment.expired')).toBe('EXPIRED');
    expect(statusFromWebhookEvent('payment.underpaid')).toBe('UNDERPAID');
    expect(statusFromWebhookEvent('fee_obligation.created')).toBeNull();
  });
});
