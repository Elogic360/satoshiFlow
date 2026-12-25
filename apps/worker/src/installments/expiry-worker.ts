import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';

export const INSTALLMENT_EXPIRY_QUEUE = QUEUE_NAMES[8]; // sf.installments.expire

export interface InstallmentExpiryJobData {
  nowIso?: string;
}

export interface InstallmentExpiryDeps {
  processExpiries: (now: Date) => Promise<{ expired: string[] }>;
}

/**
 * Layaway / instalment expiry — OPEN/PARTIALLY_PAID past expiresAt → EXPIRED + webhook.
 * Queue: sf.installments.expire / job name: installment-expiry
 */
export async function processInstallmentExpiryJob(
  job: Job<InstallmentExpiryJobData> | { data: InstallmentExpiryJobData },
  deps: InstallmentExpiryDeps,
): Promise<{ expired: string[] }> {
  const now = job.data.nowIso ? new Date(job.data.nowIso) : new Date();
  return deps.processExpiries(now);
}

export function createInstallmentExpiryWorker(options: {
  connection: ConnectionOptions;
  deps: InstallmentExpiryDeps;
}): Worker {
  return new Worker<InstallmentExpiryJobData>(
    INSTALLMENT_EXPIRY_QUEUE,
    async (job) => processInstallmentExpiryJob(job, options.deps),
    { connection: options.connection, concurrency: 1 },
  );
}
