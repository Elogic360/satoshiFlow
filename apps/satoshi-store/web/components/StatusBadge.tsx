import type { OrderStatus } from '../types.js';

const LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  PAYMENT_DETECTED: 'Payment detected (0-conf)',
  PAID: 'Paid — verified',
  EXPIRED: 'Expired',
  UNDERPAID: 'Underpaid',
  FAILED: 'Failed',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`status status--${status}`}>{LABELS[status]}</span>;
}
