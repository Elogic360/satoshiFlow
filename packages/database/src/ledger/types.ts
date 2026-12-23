export const LEDGER_DIRECTIONS = ['DEBIT', 'CREDIT'] as const;
export type LedgerDirection = (typeof LEDGER_DIRECTIONS)[number];

export const CUSTODY_SCOPES = [
  'MERCHANT_NON_CUSTODIAL',
  'PLATFORM_FEE',
  'PLATFORM_CONTROL',
] as const;
export type CustodyScope = (typeof CUSTODY_SCOPES)[number];

export const LEDGER_ACCOUNT_TYPES = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
  'CONTROL',
] as const;
export type LedgerAccountType = (typeof LEDGER_ACCOUNT_TYPES)[number];

export interface LedgerAccountRecord {
  id: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  custodyScope: CustodyScope;
  merchantId: string | null;
  currency: string;
  isActive: boolean;
}

export interface LedgerLineInput {
  accountCode: string;
  direction: LedgerDirection;
  amountSats: bigint;
  memo?: string;
}

export interface PostJournalInput {
  idempotencyKey: string;
  journalCode: string;
  paymentIntentId?: string;
  description?: string;
  nodeProof?: Record<string, unknown>;
  lines: LedgerLineInput[];
  /** Post a reversing entry of an existing journal (compensating, never mutate). */
  reversesEntryId?: string;
}

export interface LedgerLineRecord {
  id: string;
  journalEntryId: string;
  accountId: string;
  accountCode: string;
  custodyScope: CustodyScope;
  direction: LedgerDirection;
  amountSats: bigint;
  memo: string | null;
  createdAt: Date;
}

export interface LedgerJournalRecord {
  id: string;
  idempotencyKey: string;
  journalCode: string;
  paymentIntentId: string | null;
  description: string | null;
  nodeProof: Record<string, unknown> | null;
  reversesEntryId: string | null;
  createdAt: Date;
  lines: LedgerLineRecord[];
}

export type PostJournalResult =
  | { status: 'posted'; entry: LedgerJournalRecord }
  | { status: 'duplicate'; entry: LedgerJournalRecord };

export class LedgerError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}

export class UnbalancedJournalError extends LedgerError {
  constructor(debits: bigint, credits: bigint) {
    super(
      'UNBALANCED_JOURNAL',
      `Journal debits (${debits}) must equal credits (${credits})`,
    );
    this.name = 'UnbalancedJournalError';
  }
}

export class LedgerComminglingError extends LedgerError {
  constructor(message: string) {
    super('LEDGER_COMMINGLING', message);
    this.name = 'LedgerComminglingError';
  }
}

export class LedgerImmutabilityError extends LedgerError {
  constructor(message: string) {
    super('LEDGER_IMMUTABLE', message);
    this.name = 'LedgerImmutabilityError';
  }
}
