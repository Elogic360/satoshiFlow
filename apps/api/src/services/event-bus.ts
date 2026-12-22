import type { CheckoutSseEvent } from '@satoshiflow/contracts';
import type { Redis } from 'ioredis';

export interface CheckoutStreamEvent {
  event: CheckoutSseEvent;
  paymentId: string;
  status: string;
  merchantPaymentStatus?: string;
  feePaymentStatus?: string;
  selectedRail?: string | null;
  at: string;
  evidenceId?: string;
  details?: Record<string, unknown>;
}

export type CheckoutEventHandler = (event: CheckoutStreamEvent) => void;

const CHANNEL_PREFIX = 'sf:checkout:';

/**
 * Valkey/Redis-backed pub/sub with in-process fallback for tests and single-node lab.
 * Emits only verified checkout state updates — never secrets.
 */
export class CheckoutEventBus {
  private readonly local = new Map<string, Set<CheckoutEventHandler>>();
  private subscriber: Redis | null = null;
  private publisher: Redis | null = null;
  private readonly subscribedChannels = new Set<string>();

  constructor(private readonly redisFactory?: () => Redis) {}

  async connect(): Promise<void> {
    if (!this.redisFactory || this.publisher) {
      return;
    }
    this.publisher = this.redisFactory();
    this.subscriber = this.redisFactory();
    this.subscriber.on('message', (channel: string, message: string) => {
      if (!channel.startsWith(CHANNEL_PREFIX)) return;
      const paymentId = channel.slice(CHANNEL_PREFIX.length);
      try {
        const parsed = JSON.parse(message) as CheckoutStreamEvent;
        this.dispatchLocal(paymentId, parsed);
      } catch {
        // ignore malformed bus messages
      }
    });
  }

  async publish(paymentId: string, event: CheckoutStreamEvent): Promise<void> {
    this.dispatchLocal(paymentId, event);
    if (this.publisher) {
      await this.publisher.publish(`${CHANNEL_PREFIX}${paymentId}`, JSON.stringify(event));
    }
  }

  async subscribe(paymentId: string, handler: CheckoutEventHandler): Promise<() => void> {
    let set = this.local.get(paymentId);
    if (!set) {
      set = new Set();
      this.local.set(paymentId, set);
    }
    set.add(handler);

    if (this.subscriber) {
      const channel = `${CHANNEL_PREFIX}${paymentId}`;
      if (!this.subscribedChannels.has(channel)) {
        await this.subscriber.subscribe(channel);
        this.subscribedChannels.add(channel);
      }
    }

    return () => {
      const handlers = this.local.get(paymentId);
      if (!handlers) return;
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.local.delete(paymentId);
      }
    };
  }

  async close(): Promise<void> {
    this.local.clear();
    if (this.subscriber) {
      await this.subscriber.quit().catch(() => undefined);
      this.subscriber = null;
    }
    if (this.publisher) {
      await this.publisher.quit().catch(() => undefined);
      this.publisher = null;
    }
  }

  private dispatchLocal(paymentId: string, event: CheckoutStreamEvent): void {
    const handlers = this.local.get(paymentId);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(event);
      } catch {
        // subscriber errors must not break the bus
      }
    }
  }
}

export function mapStatusToCheckoutEvent(status: string): CheckoutSseEvent | null {
  switch (status) {
    case 'PAYMENT_DETECTED':
      return 'PAYMENT_DETECTED';
    case 'CONFIRMING':
      return 'CONFIRMING';
    case 'PAID':
    case 'ACCOUNTED':
      return 'PAID';
    case 'PARTIALLY_PAID':
      return 'PARTIALLY_PAID';
    case 'EXPIRED':
      return 'EXPIRED';
    case 'UNDERPAID':
      return 'UNDERPAID';
    case 'FEE_PENDING':
      return 'FEE_PENDING';
    case 'OVERPAID':
      return 'OVERPAID';
    default:
      return null;
  }
}
