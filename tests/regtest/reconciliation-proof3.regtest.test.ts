/**
 * Regtest Proof 3 — gated on REGTEST_ENABLED=1.
 *
 * Demonstrates node-verified accounting reconciliation against bitcoind +
 * merchant/fee LND nodes: merchant receipts, platform fee revenue, and
 * zero commingling of merchant proceeds in platform accounts.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BitcoinRpcClient,
  LndClient,
  buildLightningSettlementLedgerLines,
  orchestrateLightningInvoices,
  serializeLightningNodeProof,
  verifyLightningSettlement,
} from '@satoshiflow/blockchain';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  postJournalEntry,
  seedDevLedgerFixtures,
  transitionPayment,
} from '@satoshiflow/database';
import { MemoryStore } from '../../apps/api/src/store/memory-store.js';
import { ReconciliationEngine } from '../../apps/api/src/services/reconciliation-engine.js';

const enabled = process.env['REGTEST_ENABLED'] === '1';
const root = join(process.cwd());
const dataDir = process.env['REGTEST_DATA_DIR'] ?? join(root, '.regtest-data');

describe.skipIf(!enabled)('Regtest Proof 3 — Reconciliation Engine', () => {
  it('proves merchant receipts, fee revenue, and zero commingling against live nodes', async () => {
    const merchantRest =
      process.env['LND_MERCHANT_REST_URL'] ?? 'https://127.0.0.1:8082';
    const feeRest =
      process.env['LND_SATOSHIFLOW_REST_URL'] ?? 'https://127.0.0.1:8083';

    const merchantMac = readMacaroonHex('merchant', 'invoice');
    const feeMac = readMacaroonHex('satoshiflow', 'invoice');
    const merchantTls = readTlsPem('merchant');
    const feeTls = readTlsPem('satoshiflow');

    const merchantNode = new LndClient({
      implementation: 'LND',
      endpoint: merchantRest,
      credential: merchantMac,
      tlsCertPem: merchantTls,
      rejectUnauthorized: true,
      credentialLabel: 'invoice.macaroon',
      declaredPermissions: [
        'invoices:read',
        'invoices:write',
        'info:read',
        'offchain:read',
      ],
      timeoutMs: 60_000,
    });

    const feeNode = new LndClient({
      implementation: 'LND',
      endpoint: feeRest,
      credential: feeMac,
      tlsCertPem: feeTls,
      rejectUnauthorized: true,
      credentialLabel: 'invoice.macaroon',
      declaredPermissions: [
        'invoices:read',
        'invoices:write',
        'info:read',
        'offchain:read',
      ],
      timeoutMs: 60_000,
    });

    const merchantAmountSats = 80_000n;
    const feeAmountSats = 400n;
    const paymentId = 'pay_regtest_proof3';
    const merchantId = 'mer_regtest_proof3';

    const orchestrated = await orchestrateLightningInvoices({
      paymentId,
      checkoutUrl: `https://checkout.local/pay/${paymentId}`,
      merchantAmountSats,
      feeAmountSats,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantNode,
      feeNode,
      expirySeconds: 600,
    });
    if (orchestrated.feeMode !== 'CUSTOMER_DUAL_INVOICE') {
      throw new Error('expected dual invoice');
    }

    payInvoiceViaLncli('customer', orchestrated.merchantInvoice.paymentRequest);
    payInvoiceViaLncli('customer', orchestrated.feeInvoice.paymentRequest);

    const verified = await verifyLightningSettlement({
      merchantNode,
      feeNode,
      target: {
        paymentId,
        feeMode: 'CUSTOMER_DUAL_INVOICE',
        merchantPaymentHash: orchestrated.merchantInvoice.paymentHash,
        merchantNodePubkey: orchestrated.merchantNodePubkey,
        expectedMerchantSats: merchantAmountSats,
        feePaymentHash: orchestrated.feeInvoice.paymentHash,
        feeNodePubkey: orchestrated.feeNodePubkey,
        expectedFeeSats: feeAmountSats,
        feeObligationId: null,
        currentStatus: 'PAYMENT_READY',
      },
    });
    expect(verified.kind).toBe('PAID');
    expect(verified.nodeProof).toBeTruthy();

    const { ledger } = seedDevLedgerFixtures({ merchantId });
    const lines = buildLightningSettlementLedgerLines({
      merchantId,
      merchantSettledSats: verified.nodeProof!.merchantSettledSats,
      feeSettledSats: verified.nodeProof!.feeSettledSats!,
    });

    const seen = new Set<string>();
    const paid = transitionPayment(
      {
        paymentId,
        from: 'PAYMENT_READY',
        to: 'PAID',
        evidence: {
          eventId: verified.evidenceEventId,
          kind: 'lightning_merchant_settled',
          nodeProof: serializeLightningNodeProof(verified.nodeProof!),
          merchantLegSettled: true,
          feeLegSettled: true,
        },
      },
      seen,
    );
    expect(paid.outcome).toBe('applied');

    const posted = postJournalEntry(ledger, {
      idempotencyKey: `${paymentId}:SETTLEMENT`,
      journalCode: 'SETTLEMENT_DUAL_LN',
      paymentIntentId: paymentId,
      description: 'Proof 3 settlement',
      nodeProof: serializeLightningNodeProof(verified.nodeProof!),
      lines,
    });
    expect(posted.status).toBe('posted');

    const store = new MemoryStore();
    store.merchants.set(merchantId, {
      id: merchantId,
      name: 'Proof3',
      slug: 'proof3',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await store.createPayment({
      id: paymentId,
      merchantId,
      status: 'PAID',
      rail: 'LIGHTNING',
      feeMode: 'CUSTOMER_PAYS',
      lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
      merchantAmountSats,
      feeAmountSats,
      totalAmountSats: merchantAmountSats + feeAmountSats,
      feeBps: 50,
      merchantPaymentStatus: 'SETTLED',
      feePaymentStatus: 'SETTLED',
      settlementStatus: 'PAID',
      fiatAmountMinor: null,
      fiatCurrency: null,
      exchangeRateMinorPerBtc: null,
      quoteId: null,
      quoteExpiresAt: null,
      idempotencyKey: 'proof3',
      externalOrderId: null,
      metadata: {},
      checkoutUrl: null,
      expiresAt: null,
      planKind: 'MERCHANT_PAID_PERIODIC',
      feeBelowDust: false,
      dustThresholdSats: null,
      feeObligationId: null,
      merchantAddress: null,
      feeAddress: null,
      onchainUri: null,
      lightningMerchantInvoice: orchestrated.merchantInvoice.paymentRequest,
      lightningFeeInvoice: orchestrated.feeInvoice.paymentRequest,
      lightningMerchantPaymentHash: orchestrated.merchantInvoice.paymentHash,
      lightningFeePaymentHash: orchestrated.feeInvoice.paymentHash,
      lightningMerchantNodePubkey: orchestrated.merchantNodePubkey,
      lightningFeeNodePubkey: orchestrated.feeNodePubkey,
    });

    await store.createLightningAttempt({
      id: 'lat_proof3',
      paymentIntentId: paymentId,
      paymentRequest: orchestrated.merchantInvoice.paymentRequest,
      paymentHash: orchestrated.merchantInvoice.paymentHash,
      merchantAmountSats,
      merchantSettledAt: new Date(),
      feePaymentRequest: orchestrated.feeInvoice.paymentRequest,
      feePaymentHash: orchestrated.feeInvoice.paymentHash,
      feeAmountSats,
      feeSettledAt: new Date(),
      merchantNodePubkey: orchestrated.merchantNodePubkey,
      feeNodePubkey: orchestrated.feeNodePubkey,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      status: 'BOTH_SETTLED',
    });

    await store.appendLedgerJournal({
      merchantId,
      idempotencyKey: `${paymentId}:MERCHANT`,
      paymentIntentId: paymentId,
      journalCode: 'MERCHANT_DIRECT_RECEIPT',
      description: 'merchant',
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT',
          amountSats: merchantAmountSats,
          memo: 'merchant',
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT',
          amountSats: merchantAmountSats,
          memo: 'contra',
        },
      ],
    });
    await store.appendLedgerJournal({
      merchantId,
      idempotencyKey: `${paymentId}:FEE`,
      paymentIntentId: paymentId,
      journalCode: 'FEE_PLATFORM_REVENUE',
      description: 'fee',
      lines: [
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
          direction: 'DEBIT',
          amountSats: feeAmountSats,
          memo: 'fee',
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
          direction: 'CREDIT',
          amountSats: feeAmountSats,
          memo: 'fee',
        },
      ],
    });

    const rpcUrl = process.env['BITCOIN_RPC_URL'] ?? 'http://127.0.0.1:18443';
    const rpc = new BitcoinRpcClient({
      url: rpcUrl,
      user: process.env['BITCOIN_RPC_USER'] ?? 'satoshiflow',
      password: process.env['BITCOIN_RPC_PASSWORD'] ?? 'satoshiflow',
      wallet: process.env['BITCOIN_WATCH_WALLET_NAME'] ?? 'sf-watch',
    });

    const engine = new ReconciliationEngine({
      store,
      bitcoinRpc: rpc,
      feeLightningNode: feeNode,
      resolveMerchantLightningNode: async () => merchantNode,
    });

    const result = await engine.run({ merchantId, paymentIds: [paymentId] });
    expect(result.run.status).toBe('CLEAN');
    expect(result.summary.proofs.merchantDirectReceiptsMatch).toBe(true);
    expect(result.summary.proofs.platformFeeRevenueMatches).toBe(true);
    expect(result.summary.proofs.zeroComminglingOfMerchantProceeds).toBe(true);
    expect(result.discrepancies).toHaveLength(0);
  }, 180_000);
});

function readMacaroonHex(
  node: 'customer' | 'merchant' | 'satoshiflow',
  kind: 'invoice' | 'admin',
): string {
  const candidates = [
    join(dataDir, `lnd-${node}`, 'data', 'chain', 'bitcoin', 'regtest', `${kind}.macaroon`),
    join(dataDir, 'lnd', node, 'data', 'chain', 'bitcoin', 'regtest', `${kind}.macaroon`),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      return readFileSync(path).toString('hex');
    }
  }
  throw new Error(`Missing macaroon for ${node}/${kind} under ${dataDir}`);
}

function readTlsPem(node: 'customer' | 'merchant' | 'satoshiflow'): string {
  const candidates = [
    join(dataDir, `lnd-${node}`, 'tls.cert'),
    join(dataDir, 'lnd', node, 'tls.cert'),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      return readFileSync(path, 'utf8');
    }
  }
  throw new Error(`Missing TLS cert for ${node} under ${dataDir}`);
}

function payInvoiceViaLncli(node: string, paymentRequest: string): void {
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      process.env['REGTEST_COMPOSE_FILE'] ?? 'docker-compose.regtest.yml',
      'exec',
      '-T',
      `lnd-${node}`,
      'lncli',
      '--network=regtest',
      'payinvoice',
      '--force',
      paymentRequest,
    ],
    { cwd: root, stdio: 'pipe', timeout: 120_000 },
  );
}
