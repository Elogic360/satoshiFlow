import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';

export const SUBSCRIPTION_BILLING_QUEUE = QUEUE_NAMES[6]; // sf.subscriptions.bill

export interface SubscriptionBillingJobData {
  nowIso?: string;
}

export interface SubscriptionBillingDeps {
  processDueBilling: (now: Date) => Promise<{ billed: string[] }>;
}

/**
 * Subscription billing sweep — generates renewal intents, attempts NWC, falls back to invoice.
 * Queue: sf.subscriptions.bill / job name: subscription-billing
 */
export async function processSubscriptionBillingJob(
  job: Job<SubscriptionBillingJobData> | { data: SubscriptionBillingJobData },
  deps: SubscriptionBillingDeps,
): Promise<{ billed: string[] }> {
  const now = job.data.nowIso ? new Date(job.data.nowIso) : new Date();
  return deps.processDueBilling(now);
}

export function createSubscriptionBillingWorker(options: {
  connection: ConnectionOptions;
  deps: SubscriptionBillingDeps;
}): Worker {
  return new Worker<SubscriptionBillingJobData>(
    SUBSCRIPTION_BILLING_QUEUE,
    async (job) => processSubscriptionBillingJob(job, options.deps),
    { connection: options.connection, concurrency: 1 },
  );
}
