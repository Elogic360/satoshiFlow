import { QUEUE_NAMES } from '@satoshiflow/contracts';

/**
 * Worker scaffold — BullMQ processors land in Phase 6.
 * This package exists so the monorepo layout matches INTEGRATION_CONTRACTS.md.
 */
export function listWorkerQueues(): readonly string[] {
  return QUEUE_NAMES;
}

export function main(): void {
  console.log(`SatoshiFlow worker scaffold. Queues: ${QUEUE_NAMES.join(', ')}`);
}
