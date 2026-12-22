/**
 * @satoshiflow/database — Prisma schema, immutable satoshi ledger, payment state machines.
 * Legacy migrate.sql remains for apps/api/server.js until Fastify cutover.
 */

export { createPrismaClient, type PrismaClient } from './client.js';

export {
  assertCustodySeparation,
  assertJournalBalanced,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  PLATFORM_ACCOUNT_CODES,
  sumByDirection,
} from './ledger/invariants.js';

export {
  MemoryLedger,
  postJournalEntry,
} from './ledger/memory-ledger.js';

export {
  CUSTODY_SCOPES,
  LEDGER_ACCOUNT_TYPES,
  LEDGER_DIRECTIONS,
  LedgerComminglingError,
  LedgerError,
  LedgerImmutabilityError,
  UnbalancedJournalError,
  type CustodyScope,
  type LedgerAccountRecord,
  type LedgerAccountType,
  type LedgerDirection,
  type LedgerJournalRecord,
  type LedgerLineInput,
  type LedgerLineRecord,
  type PostJournalInput,
  type PostJournalResult,
} from './ledger/types.js';

export {
  assertTransitionOrThrow,
  transitionPayment,
  type AuditLogDraft,
  type PaymentTransitionInput,
  type PaymentTransitionResult,
  type SettlementEvidence,
  type SettlementEvidenceKind,
  type TransitionOutcome,
} from './state-machine/payment-transitions.js';

export {
  ALLOWED_FEE_OBLIGATION_TRANSITIONS,
  assertFeeObligationTransition,
  canTransitionFeeObligation,
  FEE_OBLIGATION_STATUSES,
  transitionFeeObligation,
  type FeeObligationStatus,
  type FeeObligationTransitionInput,
} from './state-machine/fee-obligation-transitions.js';

export {
  createMerchantControlAccounts,
  createPlatformChartOfAccounts,
  DEMO_MERCHANT,
  DEMO_WATCH_ONLY_DESCRIPTOR,
  seedDevLedgerFixtures,
  type DevSeedResult,
} from './seed/dev-fixtures.js';

export {
  MemoryOutbox,
  outboxBackoffMs,
} from './outbox/memory-outbox.js';

export type {
  AtomicSettlementCommitInput,
  EnqueueOutboxInput,
  EnqueueOutboxResult,
  OutboxEventRecord,
} from './outbox/types.js';

export type {
  DiscrepancyKind,
  ReconciliationDiscrepancyRecord,
  ReconciliationDiscrepancyStatus,
  ReconciliationRunRecord,
  ReconciliationRunStatus,
  ReconciliationSummary,
} from './reconciliation/types.js';

export const DATABASE_PACKAGE = '@satoshiflow/database' as const;

export function assertPrismaSchemaPresent(): string {
  return 'packages/database/prisma/schema.prisma';
}
