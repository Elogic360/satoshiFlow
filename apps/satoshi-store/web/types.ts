export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAYMENT_DETECTED'
  | 'PAID'
  | 'EXPIRED'
  | 'UNDERPAID'
  | 'FAILED';

export interface Book {
  sku: string;
  isbn: string;
  title: string;
  author: string;
  description: string;
  category: string;
  coverHue: number;
  priceUsd: string;
  priceSats: number;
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

export interface CartItem {
  sku: string;
  quantity: number;
}
