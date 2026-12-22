/**
 * Regtest Proof 1 — gated on REGTEST_ENABLED=1 and a live docker-compose.regtest.yml stack.
 *
 * Proves: customer signs ONE real two-output Bitcoin tx paying merchant + SatoshiFlow
 * separately; mines confirmations; watcher verifies both outputs from bitcoind; posts
 * balanced double-entry ledger; reconciles exact satoshis.
 */
import { describe, expect, it } from 'vitest';
import {
  BitcoinRpcClient,
  buildMultiOutputPlan,
  buildSettlementLedgerLines,
  exportPayToMany,
  verifyOnChainPayment,
} from '@satoshiflow/blockchain';
import {
  merchantDirectReceiptCode,
  PLATFORM_ACCOUNT_CODES,
  postJournalEntry,
  seedDevLedgerFixtures,
  transitionPayment,
} from '@satoshiflow/database';

const enabled = process.env['REGTEST_ENABLED'] === '1';

describe.skipIf(!enabled)('Regtest Proof 1 — Bitcoin multi-output', () => {
  const rpcUrl = process.env['BITCOIN_RPC_URL'] ?? 'http://127.0.0.1:18443';
  const rpcUser = process.env['BITCOIN_RPC_USER'] ?? 'satoshi';
  const rpcPassword = process.env['BITCOIN_RPC_PASSWORD'] ?? 'satoshi';

  it('customer pays merchant + fee in one tx; watcher settles ledger', async () => {
    const root = new BitcoinRpcClient({
      url: rpcUrl,
      user: rpcUser,
      password: rpcPassword,
      timeoutMs: 60_000,
    });

    await ensureWallet(root, 'customer', false);
    await ensureWallet(root, 'merchant_watch', true);
    await ensureWallet(root, 'fee_watch', true);

    const customer = root.withWallet('customer');
    const merchantWatch = root.withWallet('merchant_watch');
    const feeWatch = root.withWallet('fee_watch');

    const mineAddr = await customer.getnewaddress('miner');
    const chain = await root.getblockchaininfo();
    if (chain.blocks < 101) {
      await customer.generatetoaddress(101 - chain.blocks, mineAddr);
    }
    await customer.generatetoaddress(1, mineAddr);

    const merchantAddress = await merchantWatch.getnewaddress('merchant-recv', 'bech32');
    const feeAddress = await feeWatch.getnewaddress('fee-recv', 'bech32');

    const merchantAmountSats = 100_000n;
    const feeAmountSats = 1_000n;
    const plan = buildMultiOutputPlan({
      merchantAddress,
      feeAddress,
      merchantAmountSats,
      feeAmountSats,
    });
    expect(plan.kind).toBe('DUAL_OUTPUT');

    const exported = exportPayToMany(plan);
    expect(Object.keys(exported.bitcoinCoreOutputs)).toHaveLength(2);

    const amounts: Record<string, string> = {
      [merchantAddress]: exported.bitcoinCoreOutputs[merchantAddress]!,
      [feeAddress]: exported.bitcoinCoreOutputs[feeAddress]!,
    };
    const txid = await customer.sendmany('', amounts, 1, 'satoshiflow-proof1', [], true);
    expect(txid).toMatch(/^[0-9a-f]{64}$/);

    const mempoolView = await verifyOnChainPayment({
      rpc: root,
      target: {
        paymentId: 'pay_regtest_1',
        plan,
        txid,
        requiredConfirmations: 1,
        currentStatus: 'PAYMENT_READY',
      },
    });
    expect(mempoolView.nextStatus).toBe('PAYMENT_DETECTED');
    expect(mempoolView.kind).toBe('MEMPOOL_DETECTED');

    await customer.generatetoaddress(1, mineAddr);

    const confirmed = await verifyOnChainPayment({
      rpc: root,
      target: {
        paymentId: 'pay_regtest_1',
        plan,
        txid,
        requiredConfirmations: 1,
        currentStatus: 'PAYMENT_DETECTED',
      },
    });
    expect(confirmed.nextStatus).toBe('PAID');
    expect(confirmed.nodeProof?.txid).toBe(txid);
    expect(confirmed.nodeProof?.merchantReceivedSats).toBe(merchantAmountSats);
    expect(confirmed.nodeProof?.feeReceivedSats).toBe(feeAmountSats);

    const seen = new Set<string>();
    const detected = transitionPayment(
      {
        paymentId: 'pay_regtest_1',
        from: 'PAYMENT_READY',
        to: 'PAYMENT_DETECTED',
        evidence: {
          eventId: mempoolView.evidenceEventId,
          kind: 'onchain_mempool',
          confirmations: 0,
          rbfPossible: true,
        },
      },
      seen,
    );
    expect(detected.outcome).toBe('applied');

    const paid = transitionPayment(
      {
        paymentId: 'pay_regtest_1',
        from: 'PAYMENT_DETECTED',
        to: 'PAID',
        evidence: {
          eventId: confirmed.evidenceEventId,
          kind: 'onchain_confirmed',
          confirmations: confirmed.confirmations,
          rbfPossible: false,
          nodeProof: {
            txid,
            merchantVout: confirmed.nodeProof!.merchantVout,
            feeVout: confirmed.nodeProof!.feeVout,
            blockHash: confirmed.nodeProof!.blockHash,
            confirmations: confirmed.confirmations,
          },
          merchantLegSettled: true,
          feeLegSettled: true,
        },
      },
      seen,
    );
    expect(paid.outcome).toBe('applied');

    const { ledger, merchantId } = seedDevLedgerFixtures({ merchantId: 'mer_regtest' });
    const lines = buildSettlementLedgerLines({
      merchantId,
      merchantReceivedSats: merchantAmountSats,
      feeReceivedSats: feeAmountSats,
    });
    const posted = postJournalEntry(ledger, {
      idempotencyKey: `settle:pay_regtest_1:SETTLEMENT_DUAL:${txid}`,
      journalCode: 'SETTLEMENT_DUAL',
      paymentIntentId: 'pay_regtest_1',
      description: 'Regtest Proof 1 settlement',
      nodeProof: {
        txid,
        merchantVout: confirmed.nodeProof!.merchantVout,
        feeVout: confirmed.nodeProof!.feeVout,
        blockHash: confirmed.nodeProof!.blockHash,
        confirmations: confirmed.confirmations,
      },
      lines,
    });
    expect(posted.status).toBe('posted');

    expect(ledger.accountBalanceSats(merchantDirectReceiptCode(merchantId))).toBe(merchantAmountSats);
    expect(ledger.accountBalanceSats(PLATFORM_ACCOUNT_CODES.FEE_ASSET)).toBe(feeAmountSats);

    const debits = lines.filter((l) => l.direction === 'DEBIT').reduce((a, l) => a + l.amountSats, 0n);
    const credits = lines.filter((l) => l.direction === 'CREDIT').reduce((a, l) => a + l.amountSats, 0n);
    expect(debits).toBe(credits);

    const raw = await root.getRawTransactionVerbose(txid);
    const merchantOut = raw.vout.find((o) => o.scriptPubKey.address === merchantAddress);
    const feeOut = raw.vout.find((o) => o.scriptPubKey.address === feeAddress);
    expect(merchantOut).toBeDefined();
    expect(feeOut).toBeDefined();
    expect(btcToSats(merchantOut!.value)).toBe(merchantAmountSats);
    expect(btcToSats(feeOut!.value)).toBe(feeAmountSats);
  }, 120_000);
});

async function ensureWallet(
  rpc: BitcoinRpcClient,
  name: string,
  disablePrivateKeys: boolean,
): Promise<void> {
  try {
    await rpc.loadwallet(name);
  } catch {
    try {
      await rpc.createwallet(name, disablePrivateKeys, false, '', false, true, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already exists/i.test(message)) {
        await rpc.loadwallet(name);
      }
    }
  }
}

function btcToSats(value: number): bigint {
  const normalized = value.toFixed(8);
  const [whole, frac = ''] = normalized.split('.');
  return BigInt(whole ?? '0') * 100_000_000n + BigInt((frac + '00000000').slice(0, 8));
}
