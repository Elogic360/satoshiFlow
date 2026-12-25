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

export type ShowcaseKind = 'layaway' | 'pay_per_chapter';

export interface BookChapter {
  id: string;
  title: string;
  /** L402 debit amount in millisatoshis (string integer). */
  debitMsats: string;
}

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
  showcase?: ShowcaseKind;
  chapters?: BookChapter[];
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

export interface StoreBookClubMembership {
  id: string;
  customerRef: string;
  customerEmail: string | null;
  subscriptionId: string;
  mandateId: string | null;
  status: string;
  lastCheckoutUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreLayaway {
  id: string;
  sku: string;
  title: string;
  customerRef: string;
  installmentPlanId: string;
  status: string;
  progressBps: number;
  fxPolicy: string;
  targetAmountMinor: string;
  paidMinor: string;
  currency: string;
  unlocked: boolean;
  lastCheckoutUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreReaderPass {
  customerRef: string;
  microCreditAccountId: string;
  balanceMsats: string;
  unlockedChapters: string[];
  updatedAt: string;
}
