import { createPrefixedId } from '@satoshiflow/shared';
import {
  assertCustodySeparation,
  assertJournalBalanced,
} from './invariants.js';
import {
  LedgerError,
  LedgerImmutabilityError,
  type LedgerAccountRecord,
  type LedgerJournalRecord,
  type LedgerLineRecord,
  type PostJournalInput,
  type PostJournalResult,
} from './types.js';

/**
 * In-memory double-entry ledger for unit tests and local lab without Postgres.
 * Mirrors production invariants: balance, append-only, idempotency, non-commingling.
 */
export class MemoryLedger {
  private readonly accounts = new Map<string, LedgerAccountRecord>();
  private readonly journalsById = new Map<string, LedgerJournalRecord>();
  private readonly journalsByIdempotency = new Map<string, string>();
  private readonly journalsByPaymentCode = new Map<string, string>();

  seedAccount(account: LedgerAccountRecord): void {
    if (this.accounts.has(account.code)) {
      throw new LedgerError('DUPLICATE_ACCOUNT', `Account ${account.code} already exists`);
    }
    this.accounts.set(account.code, { ...account });
  }

  getAccount(code: string): LedgerAccountRecord | undefined {
    return this.accounts.get(code);
  }

  listAccounts(): LedgerAccountRecord[] {
    return [...this.accounts.values()];
  }

  getJournal(id: string): LedgerJournalRecord | undefined {
    return this.journalsById.get(id);
  }

  listJournals(): LedgerJournalRecord[] {
    return [...this.journalsById.values()];
  }

  private writeChain: Promise<void> = Promise.resolve();

  /**
   * Async entry point for concurrent callers. Serializes posts so two overlapping
   * first writes with the same idempotency key cannot both observe a miss.
   */
  async postJournalEntryAsync(input: PostJournalInput): Promise<PostJournalResult> {
    const run = this.writeChain.then(() => this.postJournalEntry(input));
    this.writeChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  postJournalEntry(input: PostJournalInput): PostJournalResult {
    const existingId = this.journalsByIdempotency.get(input.idempotencyKey);
    if (existingId !== undefined) {
      const existing = this.journalsById.get(existingId);
      if (existing === undefined) {
        throw new LedgerError('INTERNAL', 'Idempotency map points at missing journal');
      }
      return { status: 'duplicate', entry: existing };
    }

    if (input.paymentIntentId !== undefined) {
      const paymentKey = `${input.paymentIntentId}::${input.journalCode}`;
      const prior = this.journalsByPaymentCode.get(paymentKey);
      if (prior !== undefined) {
        const existing = this.journalsById.get(prior);
        if (existing === undefined) {
          throw new LedgerError('INTERNAL', 'Payment journal map points at missing journal');
        }
        return { status: 'duplicate', entry: existing };
      }
    }

    assertJournalBalanced(input.lines);
    assertCustodySeparation(input.journalCode, input.lines, (code) => {
      const account = this.accounts.get(code);
      if (account === undefined) {
        throw new LedgerError('UNKNOWN_ACCOUNT', `Unknown ledger account ${code}`);
      }
      return account;
    });

    if (input.reversesEntryId !== undefined) {
      const original = this.journalsById.get(input.reversesEntryId);
      if (original === undefined) {
        throw new LedgerError('UNKNOWN_JOURNAL', `Cannot reverse missing journal ${input.reversesEntryId}`);
      }
      if ([...this.journalsById.values()].some((j) => j.reversesEntryId === input.reversesEntryId)) {
        throw new LedgerError('ALREADY_REVERSED', `Journal ${input.reversesEntryId} already reversed`);
      }
    }

    const journalId = createPrefixedId('lje');
    const createdAt = new Date();
    const lines: LedgerLineRecord[] = input.lines.map((line) => {
      const account = this.accounts.get(line.accountCode);
      if (account === undefined) {
        throw new LedgerError('UNKNOWN_ACCOUNT', `Unknown ledger account ${line.accountCode}`);
      }
      return {
        id: createPrefixedId('lln'),
        journalEntryId: journalId,
        accountId: account.id,
        accountCode: account.code,
        custodyScope: account.custodyScope,
        direction: line.direction,
        amountSats: line.amountSats,
        memo: line.memo ?? null,
        createdAt,
      };
    });

    const entry: LedgerJournalRecord = {
      id: journalId,
      idempotencyKey: input.idempotencyKey,
      journalCode: input.journalCode,
      paymentIntentId: input.paymentIntentId ?? null,
      description: input.description ?? null,
      nodeProof: input.nodeProof ?? null,
      reversesEntryId: input.reversesEntryId ?? null,
      createdAt,
      lines,
    };

    this.journalsById.set(entry.id, entry);
    this.journalsByIdempotency.set(entry.idempotencyKey, entry.id);
    if (entry.paymentIntentId !== null) {
      this.journalsByPaymentCode.set(`${entry.paymentIntentId}::${entry.journalCode}`, entry.id);
    }

    return { status: 'posted', entry };
  }

  /** Mutations are forbidden — mirrors SQL append-only triggers. */
  updateJournal(_id: string): never {
    throw new LedgerImmutabilityError('LedgerJournalEntry is append-only (UPDATE rejected)');
  }

  deleteJournal(_id: string): never {
    throw new LedgerImmutabilityError('LedgerJournalEntry is append-only (DELETE rejected)');
  }

  updateLine(_id: string): never {
    throw new LedgerImmutabilityError('LedgerLine is append-only (UPDATE rejected)');
  }

  deleteLine(_id: string): never {
    throw new LedgerImmutabilityError('LedgerLine is append-only (DELETE rejected)');
  }

  accountBalanceSats(accountCode: string): bigint {
    const account = this.accounts.get(accountCode);
    if (account === undefined) {
      throw new LedgerError('UNKNOWN_ACCOUNT', `Unknown ledger account ${accountCode}`);
    }
    let balance = 0n;
    for (const journal of this.journalsById.values()) {
      for (const line of journal.lines) {
        if (line.accountId !== account.id) continue;
        balance += line.direction === 'DEBIT' ? line.amountSats : -line.amountSats;
      }
    }
    return balance;
  }
}

export function postJournalEntry(
  ledger: MemoryLedger,
  input: PostJournalInput,
): PostJournalResult {
  return ledger.postJournalEntry(input);
}
