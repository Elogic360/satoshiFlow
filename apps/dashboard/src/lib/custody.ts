import type { LedgerEntry } from '../api/types.js';

export type CustodyBucket = 'merchant' | 'platform_fee' | 'other';

const MERCHANT_PATTERN = /MERCHANT|RECEIPT|SETTLEMENT.*MERCHANT/i;
const FEE_PATTERN = /FEE|PLATFORM|REVENUE/i;

export function classifyAccountCode(accountCode: string): CustodyBucket {
  const code = accountCode.toUpperCase();
  if (MERCHANT_PATTERN.test(code)) {
    return 'merchant';
  }
  if (FEE_PATTERN.test(code)) {
    return 'platform_fee';
  }
  return 'other';
}

export function classifyLedgerEntry(entry: LedgerEntry): CustodyBucket {
  const fromJournal = entry.journal_code.toUpperCase();
  if (MERCHANT_PATTERN.test(fromJournal)) {
    return 'merchant';
  }
  if (FEE_PATTERN.test(fromJournal)) {
    return 'platform_fee';
  }
  const desc = entry.description ?? '';
  if (MERCHANT_PATTERN.test(desc)) {
    return 'merchant';
  }
  if (FEE_PATTERN.test(desc)) {
    return 'platform_fee';
  }

  const lineBuckets = entry.lines.map((line) => classifyAccountCode(line.account_code));
  if (lineBuckets.every((b) => b === 'merchant')) {
    return 'merchant';
  }
  if (lineBuckets.some((b) => b === 'platform_fee')) {
    return 'platform_fee';
  }
  if (lineBuckets.some((b) => b === 'merchant')) {
    return 'merchant';
  }
  return 'other';
}

export function custodyLabel(bucket: CustodyBucket): string {
  switch (bucket) {
    case 'merchant':
      return 'Merchant Direct Receipts';
    case 'platform_fee':
      return 'Platform Fee Revenue';
    default:
      return 'Other';
  }
}

export function sumLedgerSatsByBucket(
  entries: LedgerEntry[],
  bucket: CustodyBucket,
): bigint {
  let total = 0n;
  for (const entry of entries) {
    if (classifyLedgerEntry(entry) !== bucket) {
      continue;
    }
    for (const line of entry.lines) {
      if (classifyAccountCode(line.account_code) === bucket || bucket === classifyLedgerEntry(entry)) {
        total += BigInt(line.amount_sats);
      }
    }
  }
  return total;
}