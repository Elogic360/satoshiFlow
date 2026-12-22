import { describe, expect, it, vi } from 'vitest';
import { BitcoinRpcError } from './rpc-client.js';
import { buildMultiOutputPlan } from './multi-output.js';
import {
  buildReversalLedgerLines,
  buildSettlementLedgerLines,
  evaluateWatcherState,
  inspectTransactionOutputs,
  verifyOnChainPayment,
} from './verifier.js';
import type { DecodedRawTransaction } from './types.js';

const dualPlan = buildMultiOutputPlan({
  merchantAddress: 'bcrt1qmerchant',
  feeAddress: 'bcrt1qfee',
  merchantAmountSats: 100_000n,
  feeAmountSats: 1_000n,
});

function tx(outputs: Array<{ address: string; value: number; n: number }>, conf = 0): DecodedRawTransaction {
  return {
    txid: 'ab'.repeat(32),
    hash: 'ab'.repeat(32),
    version: 2,
    size: 200,
    vsize: 140,
    weight: 560,
    locktime: 0,
    vin: [{ txid: '00'.repeat(32), vout: 0 }],
    vout: outputs.map((o) => ({
      value: o.value,
      n: o.n,
      scriptPubKey: { address: o.address, type: 'witness_v0_keyhash' },
    })),
    confirmations: conf,
    ...(conf > 0 ? { blockhash: 'cd'.repeat(32) } : {}),
  };
}

describe('0-conf RBF guard', () => {
  it('maps 0-conf to PAYMENT_DETECTED never PAID', () => {
    const evaluated = evaluateWatcherState({
      confirmations: 0,
      requiredConfirmations: 1,
      rbfPossible: true,
      merchantLeg: 'DETECTED',
      feeLeg: 'DETECTED',
      currentStatus: 'PAYMENT_READY',
    });
    expect(evaluated.kind).toBe('MEMPOOL_DETECTED');
    expect(evaluated.nextStatus).toBe('PAYMENT_DETECTED');
  });

  it('verifyOnChainPayment never returns PAID at 0-conf', async () => {
    const rpc = {
      getRawTransactionVerbose: vi.fn().mockResolvedValue(
        tx(
          [
            { address: 'bcrt1qmerchant', value: 0.001, n: 0 },
            { address: 'bcrt1qfee', value: 0.00001, n: 1 },
          ],
          0,
        ),
      ),
      getmempoolentry: vi.fn().mockResolvedValue({ 'bip125-replaceable': true }),
      gettxout: vi.fn(),
    };

    const result = await verifyOnChainPayment({
      rpc,
      target: {
        paymentId: 'pay_1',
        plan: dualPlan,
        txid: 'ab'.repeat(32),
        requiredConfirmations: 1,
        currentStatus: 'PAYMENT_READY',
      },
    });
    expect(result.nextStatus).toBe('PAYMENT_DETECTED');
    expect(result.kind).toBe('MEMPOOL_DETECTED');
  });
});

describe('underpaid / overpaid / partial fee', () => {
  it('detects underpaid merchant output', () => {
    const inspected = inspectTransactionOutputs(
      tx([{ address: 'bcrt1qmerchant', value: 0.0005, n: 0 }], 1),
      dualPlan,
    );
    expect(inspected.merchantLeg).toBe('UNDERPAID');
  });

  it('detects overpaid merchant output', () => {
    const inspected = inspectTransactionOutputs(
      tx(
        [
          { address: 'bcrt1qmerchant', value: 0.002, n: 0 },
          { address: 'bcrt1qfee', value: 0.00001, n: 1 },
        ],
        1,
      ),
      dualPlan,
    );
    expect(inspected.merchantLeg).toBe('OVERPAID');
  });

  it('FEE_PENDING when merchant paid but fee missing', () => {
    const evaluated = evaluateWatcherState({
      confirmations: 2,
      requiredConfirmations: 1,
      rbfPossible: false,
      merchantLeg: 'DETECTED',
      feeLeg: 'MISSING',
      currentStatus: 'CONFIRMING',
    });
    expect(evaluated.kind).toBe('FEE_PENDING');
    expect(evaluated.nextStatus).toBe('PARTIALLY_PAID');
  });
});

describe('reorg / RBF replacement', () => {
  it('marks REPLACED when tx disappears from node', async () => {
    const rpc = {
      getRawTransactionVerbose: vi
        .fn()
        .mockRejectedValue(new BitcoinRpcError('getrawtransaction', -5, 'No such mempool or blockchain transaction')),
      getmempoolentry: vi.fn(),
      gettxout: vi.fn(),
    };

    const result = await verifyOnChainPayment({
      rpc,
      target: {
        paymentId: 'pay_1',
        plan: dualPlan,
        txid: 'ab'.repeat(32),
        requiredConfirmations: 1,
        currentStatus: 'PAYMENT_DETECTED',
      },
    });
    expect(result.kind).toBe('REPLACED');
    expect(result.nextStatus).toBe('REPLACED');
  });
});

describe('confirmed PAID + ledger proof helpers', () => {
  it('transitions to PAID when confirmations meet threshold', async () => {
    const rpc = {
      getRawTransactionVerbose: vi.fn().mockResolvedValue(
        tx(
          [
            { address: 'bcrt1qmerchant', value: 0.001, n: 0 },
            { address: 'bcrt1qfee', value: 0.00001, n: 1 },
          ],
          3,
        ),
      ),
      getmempoolentry: vi.fn(),
      gettxout: vi.fn(),
    };

    const result = await verifyOnChainPayment({
      rpc,
      target: {
        paymentId: 'pay_1',
        plan: dualPlan,
        txid: 'ab'.repeat(32),
        requiredConfirmations: 1,
        currentStatus: 'CONFIRMING',
      },
    });
    expect(result.kind).toBe('PAID');
    expect(result.nextStatus).toBe('PAID');
    expect(result.nodeProof?.merchantVout).toBe(0);
    expect(result.nodeProof?.feeVout).toBe(1);
    expect(result.nodeProof?.confirmations).toBe(3);
  });

  it('builds balanced settlement lines and reversal lines', () => {
    const lines = buildSettlementLedgerLines({
      merchantId: 'mer_1',
      merchantReceivedSats: 100_000n,
      feeReceivedSats: 1_000n,
    });
    const debits = lines.filter((l) => l.direction === 'DEBIT').reduce((a, l) => a + l.amountSats, 0n);
    const credits = lines.filter((l) => l.direction === 'CREDIT').reduce((a, l) => a + l.amountSats, 0n);
    expect(debits).toBe(credits);

    const reversal = buildReversalLedgerLines(lines);
    expect(reversal[0]?.direction).toBe('CREDIT');
    expect(reversal[1]?.direction).toBe('DEBIT');
  });
});
