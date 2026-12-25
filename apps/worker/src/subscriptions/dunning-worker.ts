import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';

export const SUBSCRIPTION_DUNNING_QUEUE = QUEUE_NAMES[7]; // sf.subscriptions.dunning

export interface DunningRetryJobData {
  nowIso?: string;
}

export interface DunningRetryDeps {
  processDunning: (now: Date) => Promise<{ retried: string[]; expired: string[] }>;
}

/**
 * Dunning retries on days 1, 3, 5 within grace; EXPIRED when grace ends.
 * Queue: sf.subscriptions.dunning / job name: dunning-retry
 */
export async function processDunningRetryJob(
  job: Job<DunningRetryJobData> | { data: DunningRetryJobData },
  deps: DunningRetryDeps,
): Promise<{ retried: string[]; expired: string[] }> {
  const now = job.data.nowIso ? new Date(job.data.nowIso) : new Date();
  return deps.processDunning(now);
}

export function createDunningRetryWorker(options: {
  connection: ConnectionOptions;
  deps: DunningRetryDeps;
}): Worker {
  return new Worker<DunningRetryJobData>(
    SUBSCRIPTION_DUNNING_QUEUE,
    async (job) => processDunningRetryJob(job, options.deps),
    { connection: options.connection, concurrency: 1 },
  );
}
