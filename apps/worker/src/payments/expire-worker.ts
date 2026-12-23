import { QUEUE_NAMES, type PaymentStatus } from '@satoshiflow/contracts';
import { transitionPayment } from '@satoshiflow/database';
import { metrics } from '@satoshiflow/observability';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';

export const PAYMENTS_EXPIRE_QUEUE = QUEUE_NAMES[4]; // sf.payments.expire

export interface ExpirePaymentsJobData {
  nowIso?: string;
  limit?: number;
}

export interface ExpirePaymentRecord {
  id: string;
  merchantId: string;
  status: PaymentStatus;
  expiresAt: Date | null;
  rail?: 'ONCHAIN' | 'LIGHTNING' | 'AUTO' | 'BITCOIN' | 'BOTH';
}

export interface ExpirePaymentsStore {
  listExpirablePayments(now: Date): Promise<ExpirePaymentRecord[]>;
  patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<{
      status: PaymentStatus;
      settlementStatus: PaymentStatus;
    }>,
  ): Promise<ExpirePaymentRecord | null>;
  updateBitcoinAttempt?(
    paymentIntentId: string,
    patch: { status: string },
  ): Promise<unknown>;
  updateLightningAttempt?(
    paymentIntentId: string,
    patch: { status: string },
  ): Promise<unknown>;
  getBitcoinAttempt?(paymentIntentId: string): Promise<{ status: string } | null>;
  getLightningAttempt?(paymentIntentId: string): Promise<{ status: string } | null>;
}

export interface ExpirePaymentsDeps {
  store: ExpirePaymentsStore;
  seenEventIds?: Set<string>;
  onExpired?: (payment: ExpirePaymentRecord) => Promise<void>;
}

const OPEN: ReadonlySet<PaymentStatus> = new Set([
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'UNDERPAID',
  'REPLACED',
]);

/**
 * Payment expiry sweep — transitions expired unpaid intents to EXPIRED.
 * Queue: sf.payments.expire / job name: expire-payment
 */
export async function processExpirePaymentsJob(
  job: Job<ExpirePaymentsJobData> | { data: ExpirePaymentsJobData },
  deps: ExpirePaymentsDeps,
): Promise<{ expired: string[]; skipped: string[] }> {
  const now = job.data.nowIso ? new Date(job.data.nowIso) : new Date();
  const seen = deps.seenEventIds ?? new Set<string>();
  const candidates = await deps.store.listExpirablePayments(now);
  const limited =
    typeof job.data.limit === 'number' ? candidates.slice(0, job.data.limit) : candidates;

  const expired: string[] = [];
  const skipped: string[] = [];

  for (const payment of limited) {
    if (!OPEN.has(payment.status)) {
      skipped.push(payment.id);
      continue;
    }

    const evidenceId = `expire:${payment.id}:${payment.expiresAt?.toISOString() ?? now.toISOString()}`;
    const result = transitionPayment(
      {
        paymentId: payment.id,
        from: payment.status,
        to: 'EXPIRED',
        evidence: { eventId: evidenceId, kind: 'expired' },
      },
      seen,
    );

    if (result.outcome !== 'applied') {
      skipped.push(payment.id);
      continue;
    }

    const updated = await deps.store.patchPayment(payment.merchantId, payment.id, {
      status: 'EXPIRED',
      settlementStatus: 'EXPIRED',
    });
    if (!updated) {
      skipped.push(payment.id);
      continue;
    }

    if (deps.store.getBitcoinAttempt && deps.store.updateBitcoinAttempt) {
      const btc = await deps.store.getBitcoinAttempt(payment.id);
      if (btc && btc.status !== 'CONFIRMED_N' && btc.status !== 'SUPERSEDED') {
        await deps.store.updateBitcoinAttempt(payment.id, { status: 'EXPIRED' });
      }
    }
    if (deps.store.getLightningAttempt && deps.store.updateLightningAttempt) {
      const ln = await deps.store.getLightningAttempt(payment.id);
      if (
        ln &&
        ln.status !== 'BOTH_SETTLED' &&
        ln.status !== 'MERCHANT_SETTLED_OBLIGATION' &&
        ln.status !== 'SUPERSEDED'
      ) {
        await deps.store.updateLightningAttempt(payment.id, { status: 'EXPIRED' });
      }
    }

    if (deps.onExpired) {
      await deps.onExpired(updated);
    }
    metrics.recordPaymentIntent('expired', expiryRailLabel(updated.rail ?? payment.rail));
    expired.push(payment.id);
  }

  return { expired, skipped };
}

function expiryRailLabel(
  rail: ExpirePaymentRecord['rail'],
): 'ONCHAIN' | 'LIGHTNING' | 'AUTO' {
  if (rail === 'ONCHAIN' || rail === 'BITCOIN') return 'ONCHAIN';
  if (rail === 'LIGHTNING') return 'LIGHTNING';
  return 'AUTO';
}

export function createExpirePaymentsWorker(options: {
  connection: ConnectionOptions;
  deps: ExpirePaymentsDeps;
}): Worker<ExpirePaymentsJobData> {
  return new Worker<ExpirePaymentsJobData>(
    PAYMENTS_EXPIRE_QUEUE,
    async (job) => processExpirePaymentsJob(job, options.deps),
    {
      connection: options.connection,
      concurrency: 1,
    },
  );
}
