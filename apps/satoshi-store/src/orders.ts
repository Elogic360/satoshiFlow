import { createHash, randomUUID } from 'node:crypto';
import type { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { getBookBySku } from './catalogue.js';
import { canTransitionOrder } from './order-state.js';
import type { StoreRepository } from './repository.js';
import type { CreateOrderInput, OrderLine, OrderStatus, StoreOrder } from './types.js';

export class OrderService {
  constructor(
    private readonly repo: StoreRepository,
    private readonly client: SatoshiFlowClient,
    private readonly options: {
      publicUrl: string;
      checkoutBaseUrl: string;
    },
  ) {}

  list(): StoreOrder[] {
    return this.repo.listOrders();
  }

  get(id: string): StoreOrder | undefined {
    return this.repo.getOrder(id);
  }

  async create(input: CreateOrderInput): Promise<StoreOrder> {
    if (!input.items.length) {
      throw new StoreHttpError(400, 'Cart is empty');
    }

    const lines: OrderLine[] = [];
    let totalSats = 0;
    let totalUsdCents = 0;

    for (const item of input.items) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
        throw new StoreHttpError(400, `Invalid quantity for ${item.sku}`);
      }
      const book = getBookBySku(item.sku);
      if (!book) {
        throw new StoreHttpError(400, `Unknown book SKU: ${item.sku}`);
      }
      lines.push({
        sku: book.sku,
        title: book.title,
        author: book.author,
        quantity: item.quantity,
        unitPriceSats: book.priceSats,
        unitPriceUsd: book.priceUsd,
      });
      totalSats += book.priceSats * item.quantity;
      totalUsdCents += Math.round(Number(book.priceUsd) * 100) * item.quantity;
    }

    const orderId = this.repo.createOrderId();
    const now = new Date().toISOString();
    const returnUrl = `${trimSlash(this.options.publicUrl)}/orders/${orderId}/return`;
    const cancelUrl = `${trimSlash(this.options.publicUrl)}/cart?cancelled=${orderId}`;

    const pending: StoreOrder = {
      id: orderId,
      status: 'PENDING_PAYMENT',
      lines,
      totalSats,
      totalUsd: (totalUsdCents / 100).toFixed(2),
      paymentIntentId: null,
      checkoutUrl: null,
      customerEmail: input.customerEmail ?? null,
      createdAt: now,
      updatedAt: now,
      paidAt: null,
      receiptCode: null,
    };
    this.repo.saveOrder(pending);

    const idempotencyKey = `satoshi-store-${orderId}`;
    const payment = await this.client.payments.create({
      amountSats: String(totalSats),
      currency: 'USD',
      railPreference: input.railPreference ?? 'AUTO',
      feeMode: 'CUSTOMER_PAYS',
      lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
      externalOrderId: orderId,
      idempotencyKey,
      metadata: {
        merchant: 'satoshi-store',
        orderId,
        returnUrl,
        cancelUrl,
        return_url: returnUrl,
        cancel_url: cancelUrl,
      },
    });

    const checkoutUrl =
      payment.checkout_url ??
      `${trimSlash(this.options.checkoutBaseUrl)}/pay/${payment.id}`;

    const created: StoreOrder = {
      ...pending,
      paymentIntentId: payment.id,
      checkoutUrl,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveOrder(created);
  }

  applyStatus(orderId: string, next: OrderStatus): StoreOrder {
    const order = this.repo.getOrder(orderId);
    if (!order) {
      throw new StoreHttpError(404, 'Order not found');
    }
    if (!canTransitionOrder(order.status, next)) {
      throw new StoreHttpError(
        409,
        `Illegal order transition ${order.status} → ${next}`,
      );
    }
    if (order.status === next) {
      return order;
    }

    const updated: StoreOrder = {
      ...order,
      status: next,
      updatedAt: new Date().toISOString(),
      paidAt: next === 'PAID' ? new Date().toISOString() : order.paidAt,
      receiptCode:
        next === 'PAID'
          ? (order.receiptCode ?? mintReceiptCode(order.id, order.paymentIntentId ?? ''))
          : order.receiptCode,
    };
    return this.repo.saveOrder(updated);
  }

  getDownload(orderId: string): {
    orderId: string;
    receiptCode: string;
    books: Array<{ sku: string; title: string; downloadToken: string }>;
  } {
    const order = this.repo.getOrder(orderId);
    if (!order) {
      throw new StoreHttpError(404, 'Order not found');
    }
    if (order.status !== 'PAID' || !order.receiptCode) {
      throw new StoreHttpError(
        403,
        'Receipt locked until SatoshiFlow webhook confirms PAID',
      );
    }
    return {
      orderId: order.id,
      receiptCode: order.receiptCode,
      books: order.lines.map((line) => ({
        sku: line.sku,
        title: line.title,
        downloadToken: createHash('sha256')
          .update(`${order.receiptCode}:${line.sku}`)
          .digest('hex')
          .slice(0, 24),
      })),
    };
  }
}

export class StoreHttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'StoreHttpError';
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/$/, '');
}

function mintReceiptCode(orderId: string, paymentIntentId: string): string {
  return createHash('sha256')
    .update(`${orderId}:${paymentIntentId}:${randomUUID()}`)
    .digest('hex')
    .slice(0, 32);
}
