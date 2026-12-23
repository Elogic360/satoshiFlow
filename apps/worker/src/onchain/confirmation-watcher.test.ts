import { describe, expect, it, vi } from 'vitest';
import {
  buildSettlementLedgerLines,
  type BitcoinRpcClient,
} from '@satoshiflow/blockchain';
import {
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  PLATFORM_ACCOUNT_CODES,
  seedDevLedgerFixtures,
} from '@satoshiflow/database';
import { processOnchainWatchJob, type OnchainWatchStore, type WatchPaymentRecord } from './confirmation-watcher.js';

function makeStore(payment: WatchPaymentRecord): OnchainWatchStore & {
  payment: WatchPaymentRecord;
  attempt: { status: string; confirmations: number };
} {
  const state = {
    payment: { ...payment },
    attempt: { status: 'MEMPOOL_SEEN', confirmations: 0 },
  };
  return {
    get payment() {
      return state.payment;
    },
    get attempt() {
      return state.attempt;
    },
    async getPaymentById() {
      return state.payment;
    },
    async patchPayment(_m, _id, patch) {
      state.payment = { ...state.payment, ...patch };
      return state.payment;
    },
    async getBitcoinAttempt() {
      return {
        paymentIntentId: payment.id,
        txid: 'ab'.repeat(32),
        requiredConfirmations: 1,
        expectedMerchantSats: payment.merchantAmountSats,
        expectedFeeSats: payment.feeAmountSats,
        status: state.attempt.status,
      };
    },
    async updateBitcoinAttempt(_id, patch) {
      state.attempt = { ...state.attempt, ...patch };
      return {
        paymentIntentId: payment.id,
        txid: 'ab'.repeat(32),
        requiredConfirmations: 1,
        expectedMerchantSats: payment.merchantAmountSats,
        expectedFeeSats: payment.feeAmountSats,
        status: state.attempt.status,
      };
    },
  };
}

describe('confirmation watcher worker', () => {
  const basePayment: WatchPaymentRecord = {
    id: 'pay_test',
    merchantId: 'mer_test',
    status: 'PAYMENT_READY',
    merchantAmountSats: 100_000n,
    feeAmountSats: 1_000n,
    feeMode: 'CUSTOMER_PAYS',
    feeBps: 50,
    planKind: 'DUAL_OUTPUT',
    merchantAddress: 'bcrt1qmerchant',
    feeAddress: 'bcrt1qfee',
    feeObligationId: null,
    feePaymentStatus: 'PENDING',
  };

  it('posts double-entry ledger with txid:vout proof on confirmed PAID', async () => {
    const { ledger, merchantId } = seedDevLedgerFixtures({ merchantId: 'mer_test' });
    const store = makeStore({ ...basePayment, merchantId, status: 'CONFIRMING' });
    const enqueuePaymentPaid = vi.fn().mockResolvedValue([]);

    const rpc = {
      getRawTransactionVerbose: vi.fn().mockResolvedValue({
        txid: 'ab'.repeat(32),
        hash: 'ab'.repeat(32),
        version: 2,
        size: 200,
        vsize: 140,
        weight: 560,
        locktime: 0,
        vin: [],
        vout: [
          {
            value: 0.001,
            n: 0,
            scriptPubKey: { address: 'bcrt1qmerchant' },
          },
          {
            value: 0.00001,
            n: 1,
            scriptPubKey: { address: 'bcrt1qfee' },
          },
        ],
        confirmations: 2,
        blockhash: 'cd'.repeat(32),
      }),
      getmempoolentry: vi.fn(),
      gettxout: vi.fn(),
    } as unknown as BitcoinRpcClient;

    const result = await processOnchainWatchJob(
      {
        data: {
          paymentId: 'pay_test',
          merchantId,
          txid: 'ab'.repeat(32),
          requiredConfirmations: 1,
        },
      },
      {
        rpc,
        store,
        ledger,
        seenEventIds: new Set(),
        enqueuePaymentPaid,
      },
    );

    expect(result.nextStatus).toBe('PAID');
    expect(store.payment.status).toBe('ACCOUNTED');
    expect(enqueuePaymentPaid).toHaveBeenCalledOnce();

    const journals = ledger.listJournals();
    expect(journals.length).toBeGreaterThanOrEqual(1);
    const settle = journals.find((j) => j.journalCode === 'SETTLEMENT_DUAL');
    expect(settle).toBeDefined();
    expect(settle?.nodeProof).toMatchObject({
      txid: 'ab'.repeat(32),
      merchantVout: 0,
      feeVout: 1,
    });
    expect(ledger.accountBalanceSats(merchantDirectReceiptCode(merchantId))).toBe(100_000n);
    expect(ledger.accountBalanceSats(PLATFORM_ACCOUNT_CODES.FEE_ASSET)).toBe(1_000n);

    // Balanced
    const lines = buildSettlementLedgerLines({
      merchantId,
      merchantReceivedSats: 100_000n,
      feeReceivedSats: 1_000n,
    });
    expect(lines).toHaveLength(4);
    expect(merchantDirectContraCode(merchantId)).toContain(merchantId);
  });

  it('keeps 0-conf at PAYMENT_DETECTED and does not enqueue payment.paid', async () => {
    const store = makeStore({ ...basePayment, status: 'PAYMENT_READY' });
    const enqueuePaymentPaid = vi.fn();
    const rpc = {
      getRawTransactionVerbose: vi.fn().mockResolvedValue({
        txid: 'ab'.repeat(32),
        hash: 'ab'.repeat(32),
        version: 2,
        size: 100,
        vsize: 100,
        weight: 400,
        locktime: 0,
        vin: [],
        vout: [
          { value: 0.001, n: 0, scriptPubKey: { address: 'bcrt1qmerchant' } },
          { value: 0.00001, n: 1, scriptPubKey: { address: 'bcrt1qfee' } },
        ],
        confirmations: 0,
      }),
      getmempoolentry: vi.fn().mockResolvedValue({ 'bip125-replaceable': true }),
      gettxout: vi.fn(),
    } as unknown as BitcoinRpcClient;

    const result = await processOnchainWatchJob(
      {
        data: {
          paymentId: 'pay_test',
          merchantId: 'mer_test',
          txid: 'ab'.repeat(32),
          requiredConfirmations: 1,
        },
      },
      { rpc, store, seenEventIds: new Set(), enqueuePaymentPaid },
    );

    expect(result.nextStatus).toBe('PAYMENT_DETECTED');
    expect(store.payment.status).toBe('PAYMENT_DETECTED');
    expect(enqueuePaymentPaid).not.toHaveBeenCalled();
  });

  it('posts reversal journal on reorg without mutating original', async () => {
    const { ledger, merchantId } = seedDevLedgerFixtures({ merchantId: 'mer_reorg' });
    ledger.postJournalEntry({
      idempotencyKey: 'settle:pay_reorg:SETTLEMENT_DUAL',
      journalCode: 'SETTLEMENT_DUAL',
      paymentIntentId: 'pay_reorg',
      nodeProof: { txid: 'ab'.repeat(32), merchantVout: 0, feeVout: 1 },
      lines: buildSettlementLedgerLines({
        merchantId,
        merchantReceivedSats: 100_000n,
        feeReceivedSats: 1_000n,
      }),
    });
    const originalId = ledger.listJournals()[0]!.id;

    const store = makeStore({
      ...basePayment,
      id: 'pay_reorg',
      merchantId,
      status: 'PAYMENT_DETECTED',
    });

    const rpc = {
      getRawTransactionVerbose: vi.fn().mockRejectedValue(
        Object.assign(new Error('No such mempool or blockchain transaction'), {
          name: 'BitcoinRpcError',
          code: -5,
          rpcMethod: 'getrawtransaction',
        }),
      ),
      getmempoolentry: vi.fn(),
      gettxout: vi.fn(),
    } as unknown as BitcoinRpcClient;

    // Use real BitcoinRpcError
    const { BitcoinRpcError } = await import('@satoshiflow/blockchain');
    rpc.getRawTransactionVerbose = vi
      .fn()
      .mockRejectedValue(new BitcoinRpcError('getrawtransaction', -5, 'missing'));

    await processOnchainWatchJob(
      {
        data: {
          paymentId: 'pay_reorg',
          merchantId,
          txid: 'ab'.repeat(32),
          requiredConfirmations: 1,
        },
      },
      { rpc, store, ledger, seenEventIds: new Set() },
    );

    expect(store.payment.status).toBe('REPLACED');
    const journals = ledger.listJournals();
    expect(journals.some((j) => j.reversesEntryId === originalId)).toBe(true);
    expect(ledger.getJournal(originalId)?.lines).toHaveLength(4);
  });
});
