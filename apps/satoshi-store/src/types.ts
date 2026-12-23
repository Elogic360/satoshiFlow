/**
 * Store-local commerce types. Independent of SatoshiFlow DB / Prisma models.
 */

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAYMENT_DETECTED',
  'PAID',
  'EXPIRED',
  'UNDERPAID',
  'FAILED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type BookCategory = 'bitcoin' | 'lightning' | 'distributed-systems' | 'fintech';

export interface Book {
  sku: string;
  isbn: string;
  title: string;
  author: string;
  description: string;
  category: BookCategory;
  coverHue: number;
  priceUsd: string;
  priceSats: number;
}

export interface CartLine {
  sku: string;
  quantity: number;
}

export interface OrderLine {
  sku: string;
  title: string;
  author: string;
  quantity: number;
  unitPriceSats: number;
  unitPriceUsd: string;
}

export interface StoreOrder {
  id: string;
  status: OrderStatus;
  lines: OrderLine[];
  totalSats: number;
  totalUsd: string;
  paymentIntentId: string | null;
  checkoutUrl: string | null;
  customerEmail: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  /** Digital fulfillment payload unlocked only when status === PAID. */
  receiptCode: string | null;
}

export interface WebhookAuditEntry {
  id: string;
  eventId: string;
  eventType: string;
  paymentIntentId: string | null;
  orderId: string | null;
  accepted: boolean;
  duplicate: boolean;
  detail: string;
  receivedAt: string;
}

export interface CreateOrderInput {
  items: CartLine[];
  customerEmail?: string;
  railPreference?: 'AUTO' | 'ONCHAIN' | 'LIGHTNING';
}
