import { describe, expect, it } from 'vitest';
import {
  LedgerComminglingError,
  LedgerImmutabilityError,
  PLATFORM_ACCOUNT_CODES,
  UnbalancedJournalError,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  seedDevLedgerFixtures,
} from '../index.js';

describe('@satoshiflow/database ledger', () => {
  it('posts a balanced dual-settlement journal and is idempotent', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    const merchantSats = 100_000n;
    const feeSats = 503n;

    const input = {
      idempotencyKey: 'settle:pay_demo:SETTLEMENT_DUAL',
      journalCode: 'SETTLEMENT_DUAL',
      paymentIntentId: 'pay_demo',
      nodeProof: {
        merchant: { txid: 'ab'.repeat(32), vout: 0, sats: Number(merchantSats) },
        fee: { txid: 'ab'.repeat(32), vout: 1, sats: Number(feeSats) },
      },
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT' as const,
          amountSats: merchantSats,
          memo: 'Merchant direct receipt',
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT' as const,
          amountSats: merchantSats,
          memo: 'Merchant direct contra',
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
          direction: 'DEBIT' as const,
          amountSats: feeSats,
          memo: 'Platform fee asset',
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
          direction: 'CREDIT' as const,
          amountSats: feeSats,
          memo: 'Platform fee revenue',
        },
      ],
    };

    const first = ledger.postJournalEntry(input);
    expect(first.status).toBe('posted');
    expect(first.entry.lines).toHaveLength(4);

    const second = ledger.postJournalEntry(input);
    expect(second.status).toBe('duplicate');
    expect(second.entry.id).toBe(first.entry.id);

    expect(ledger.accountBalanceSats(merchantDirectReceiptCode(merchantId))).toBe(merchantSats);
    expect(ledger.accountBalanceSats(PLATFORM_ACCOUNT_CODES.FEE_ASSET)).toBe(feeSats);
  });

  it('rejects unbalanced journals', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    expect(() =>
      ledger.postJournalEntry({
        idempotencyKey: 'bad:unbalanced',
        journalCode: 'MERCHANT_SETTLEMENT',
        lines: [
          {
            accountCode: merchantDirectReceiptCode(merchantId),
            direction: 'DEBIT',
            amountSats: 100n,
          },
          {
            accountCode: merchantDirectContraCode(merchantId),
            direction: 'CREDIT',
            amountSats: 99n,
          },
        ],
      }),
    ).toThrow(UnbalancedJournalError);
  });

  it('rejects amountSats <= 0', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    expect(() =>
      ledger.postJournalEntry({
        idempotencyKey: 'bad:zero',
        journalCode: 'MERCHANT_SETTLEMENT',
        lines: [
          {
            accountCode: merchantDirectReceiptCode(merchantId),
            direction: 'DEBIT',
            amountSats: 0n,
          },
          {
            accountCode: merchantDirectContraCode(merchantId),
            direction: 'CREDIT',
            amountSats: 0n,
          },
        ],
      }),
    ).toThrow(/amountSats must be > 0/);
  });

  it('rejects commingling merchant receipts into PLATFORM_FEE accounts', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    expect(() =>
      ledger.postJournalEntry({
        idempotencyKey: 'bad:commingle',
        journalCode: 'MERCHANT_SETTLEMENT',
        lines: [
          {
            accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
            direction: 'DEBIT',
            amountSats: 100_000n,
          },
          {
            accountCode: merchantDirectContraCode(merchantId),
            direction: 'CREDIT',
            amountSats: 100_000n,
          },
        ],
      }),
    ).toThrow(LedgerComminglingError);
  });

  it('rejects posting fee journals onto MERCHANT_NON_CUSTODIAL accounts', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    expect(() =>
      ledger.postJournalEntry({
        idempotencyKey: 'bad:fee-on-merchant',
        journalCode: 'FEE_SETTLEMENT',
        lines: [
          {
            accountCode: merchantDirectReceiptCode(merchantId),
            direction: 'DEBIT',
            amountSats: 500n,
          },
          {
            accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
            direction: 'CREDIT',
            amountSats: 500n,
          },
        ],
      }),
    ).toThrow(LedgerComminglingError);
  });

  it('rejects UPDATE/DELETE (append-only immutability)', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    const posted = ledger.postJournalEntry({
      idempotencyKey: 'immut:1',
      journalCode: 'MERCHANT_SETTLEMENT',
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT',
          amountSats: 1_000n,
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT',
          amountSats: 1_000n,
        },
      ],
    });
    expect(posted.status).toBe('posted');

    expect(() => ledger.updateJournal(posted.entry.id)).toThrow(LedgerImmutabilityError);
    expect(() => ledger.deleteJournal(posted.entry.id)).toThrow(LedgerImmutabilityError);
    expect(() => ledger.updateLine(posted.entry.lines[0]!.id)).toThrow(LedgerImmutabilityError);
    expect(() => ledger.deleteLine(posted.entry.lines[0]!.id)).toThrow(LedgerImmutabilityError);
  });

  it('posts a reversing entry instead of mutating the original', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    const original = ledger.postJournalEntry({
      idempotencyKey: 'rev:orig',
      journalCode: 'MERCHANT_SETTLEMENT',
      paymentIntentId: 'pay_rev',
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT',
          amountSats: 2_000n,
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT',
          amountSats: 2_000n,
        },
      ],
    });
    expect(original.status).toBe('posted');

    const reversal = ledger.postJournalEntry({
      idempotencyKey: 'rev:undo',
      journalCode: 'REVERSAL_MERCHANT_SETTLEMENT',
      paymentIntentId: 'pay_rev',
      reversesEntryId: original.entry.id,
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'CREDIT',
          amountSats: 2_000n,
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'DEBIT',
          amountSats: 2_000n,
        },
      ],
    });
    expect(reversal.status).toBe('posted');
    expect(reversal.entry.reversesEntryId).toBe(original.entry.id);
    expect(ledger.accountBalanceSats(merchantDirectReceiptCode(merchantId))).toBe(0n);
  });
});
