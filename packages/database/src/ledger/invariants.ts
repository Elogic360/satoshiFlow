import {
  LedgerComminglingError,
  LedgerError,
  UnbalancedJournalError,
  type CustodyScope,
  type LedgerAccountRecord,
  type LedgerLineInput,
} from './types.js';

export function sumByDirection(
  lines: ReadonlyArray<Pick<LedgerLineInput, 'direction' | 'amountSats'>>,
): { debits: bigint; credits: bigint } {
  let debits = 0n;
  let credits = 0n;
  for (const line of lines) {
    if (line.amountSats <= 0n) {
      throw new LedgerError('INVALID_AMOUNT', 'Ledger line amountSats must be > 0');
    }
    if (line.direction === 'DEBIT') {
      debits += line.amountSats;
    } else {
      credits += line.amountSats;
    }
  }
  return { debits, credits };
}

export function assertJournalBalanced(lines: ReadonlyArray<LedgerLineInput>): void {
  if (lines.length < 2) {
    throw new LedgerError('INVALID_JOURNAL', 'Journal requires at least two lines');
  }
  const { debits, credits } = sumByDirection(lines);
  if (debits !== credits) {
    throw new UnbalancedJournalError(debits, credits);
  }
}

/**
 * Strict separation: merchant direct receipts never post into PLATFORM_FEE accounts,
 * and platform fee revenue never posts into MERCHANT_NON_CUSTODIAL accounts.
 *
 * Journal code prefixes:
 * - MERCHANT_* → MERCHANT_NON_CUSTODIAL + PLATFORM_CONTROL only
 * - FEE_* → PLATFORM_FEE + PLATFORM_CONTROL only
 * - SETTLEMENT_* / DUAL_* / REVERSAL_* → both scopes allowed on distinct lines
 */
export function assertCustodySeparation(
  journalCode: string,
  lines: ReadonlyArray<LedgerLineInput>,
  resolveAccount: (code: string) => LedgerAccountRecord,
): void {
  const upper = journalCode.toUpperCase();
  const merchantOnly = upper.startsWith('MERCHANT_');
  const feeOnly = upper.startsWith('FEE_');

  for (const line of lines) {
    const account = resolveAccount(line.accountCode);
    if (!account.isActive) {
      throw new LedgerError('INACTIVE_ACCOUNT', `Account ${account.code} is inactive`);
    }

    if (merchantOnly && account.custodyScope === 'PLATFORM_FEE') {
      throw new LedgerComminglingError(
        `Journal ${journalCode} cannot post to PLATFORM_FEE account ${account.code} (merchant receipt path)`,
      );
    }
    if (feeOnly && account.custodyScope === 'MERCHANT_NON_CUSTODIAL') {
      throw new LedgerComminglingError(
        `Journal ${journalCode} cannot post to MERCHANT_NON_CUSTODIAL account ${account.code} (fee path)`,
      );
    }
  }

  // Combined settlement: merchant sats must land only on MERCHANT_NON_CUSTODIAL;
  // fee sats only on PLATFORM_FEE. PLATFORM_CONTROL may balance either side.
  if (!merchantOnly && !feeOnly) {
    const scopesUsed = new Set<CustodyScope>();
    for (const line of lines) {
      scopesUsed.add(resolveAccount(line.accountCode).custodyScope);
    }
    if (
      scopesUsed.has('MERCHANT_NON_CUSTODIAL') &&
      scopesUsed.has('PLATFORM_FEE') === false &&
      upper.includes('FEE')
    ) {
      throw new LedgerComminglingError(
        `Journal ${journalCode} references fee settlement without PLATFORM_FEE accounts`,
      );
    }
  }
}

/** Chart-of-accounts codes used by seed + posting helpers. */
export const PLATFORM_ACCOUNT_CODES = {
  FEE_ASSET: 'PLATFORM_FEE_ASSET',
  FEE_REVENUE: 'PLATFORM_FEE_REVENUE',
  CONTROL_CLEARING: 'PLATFORM_CONTROL_CLEARING',
} as const;

export function merchantDirectReceiptCode(merchantId: string): string {
  return `MERCHANT_${merchantId}_DIRECT_RECEIPT`;
}

export function merchantDirectContraCode(merchantId: string): string {
  return `MERCHANT_${merchantId}_DIRECT_CONTRA`;
}
