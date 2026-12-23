import type { OutboxEventStatus, WebhookEventType } from '@satoshiflow/contracts';

export interface OutboxEventRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: OutboxEventStatus;
  attempts: number;
  availableAt: Date;
  publishedAt: Date | null;
  lastError: string | null;
  idempotencyKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnqueueOutboxInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  availableAt?: Date;
}

/**
 * Helper shape for atomically recording a verified payment transition +
 * ledger journal + webhook outbox rows. Implementations may wrap in a
 * Prisma interactive transaction; MemoryStore runs sequentially.
 */
export interface AtomicSettlementCommitInput {
  paymentIntentId: string;
  merchantId: string;
  fromStatus: string;
  toStatus: string;
  evidenceId: string;
  webhookEventType: WebhookEventType;
  webhookPayload: Record<string, unknown>;
  /** Optional ledger journal already posted separately; outbox still records transition. */
  nodeProof?: Record<string, unknown>;
}

export type EnqueueOutboxResult =
  | { status: 'enqueued'; event: OutboxEventRecord }
  | { status: 'duplicate'; event: OutboxEventRecord };
