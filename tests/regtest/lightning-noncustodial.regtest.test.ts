/**
 * Regtest Proof 2 — gated on REGTEST_ENABLED=1 and docker-compose.regtest.yml
 * (bitcoind + lnd-customer + lnd-merchant + lnd-satoshiflow).
 *
 * Proves: customer pays merchant's own LND node AND SatoshiFlow's separate fee
 * LND node independently; watcher verifies both via real LookupInvoice r_hash;
 * posts balanced double-entry ledger; reconciles exact satoshis.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LndClient,
  buildLightningSettlementLedgerLines,
  orchestrateLightningInvoices,
  serializeLightningNodeProof,
  verifyLightningSettlement,
} from '@satoshiflow/blockchain';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectReceiptCode,
  postJournalEntry,
  seedDevLedgerFixtures,
  transitionPayment,
} from '@satoshiflow/database';

const enabled = process.env['REGTEST_ENABLED'] === '1';
const root = join(process.cwd());
const dataDir = process.env['REGTEST_DATA_DIR'] ?? join(root, '.regtest-data');
const composeFile = process.env['REGTEST_COMPOSE_FILE'] ?? 'docker-compose.regtest.yml';

describe.skipIf(!enabled)('Regtest Proof 2 — Lightning non-custodial dual invoice', () => {
  it('customer pays merchant + fee nodes independently; watcher settles ledger', async () => {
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

    const merchantAmountSats = 100_000n;
    const feeAmountSats = 500n;

    const orchestrated = await orchestrateLightningInvoices({
      paymentId: 'pay_regtest_ln_2',
      checkoutUrl: 'https://checkout.local/pay/pay_regtest_ln_2',
      merchantAmountSats,
      feeAmountSats,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantNode,
      feeNode,
      expirySeconds: 600,
    });

    expect(orchestrated.feeMode).toBe('CUSTOMER_DUAL_INVOICE');
    expect(orchestrated.customerWalletPayments).toBe(2);
    expect(orchestrated.presentation.fakeSinglePaymentSplit).toBe(false);
    if (orchestrated.feeMode !== 'CUSTOMER_DUAL_INVOICE') {
      throw new Error('expected dual invoice');
    }

    // Customer pays each invoice independently via lncli (admin only inside regtest harness).
    payInvoiceViaLncli('customer', orchestrated.merchantInvoice.paymentRequest);
    payInvoiceViaLncli('customer', orchestrated.feeInvoice.paymentRequest);

    const verified = await verifyLightningSettlement({
      merchantNode,
      feeNode,
      target: {
        paymentId: 'pay_regtest_ln_2',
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
    expect(verified.nextStatus).toBe('PAID');
    expect(verified.merchantLeg).toBe('CONFIRMED');
    expect(verified.feeLeg).toBe('CONFIRMED');
    expect(verified.nodeProof?.merchantSettledSats).toBe(merchantAmountSats);
    expect(verified.nodeProof?.feeSettledSats).toBe(feeAmountSats);

    // Independent LookupInvoice r_hash reconciliation
    const merchantLookup = await merchantNode.lookupInvoice(
      orchestrated.merchantInvoice.paymentHash,
    );
    const feeLookup = await feeNode.lookupInvoice(orchestrated.feeInvoice.paymentHash);
    expect(merchantLookup.state).toBe('SETTLED');
    expect(feeLookup.state).toBe('SETTLED');
    expect(merchantLookup.amountPaidSats).toBe(merchantAmountSats);
    expect(feeLookup.amountPaidSats).toBe(feeAmountSats);

    const merchantId = 'mer_regtest_ln';
    const { ledger } = seedDevLedgerFixtures({ merchantId });
    const lines = buildLightningSettlementLedgerLines({
      merchantId,
      merchantSettledSats: verified.nodeProof!.merchantSettledSats,
      feeSettledSats: verified.nodeProof!.feeSettledSats!,
    });
    const debit = lines
      .filter((l) => l.direction === 'DEBIT')
      .reduce((s, l) => s + l.amountSats, 0n);
    const credit = lines
      .filter((l) => l.direction === 'CREDIT')
      .reduce((s, l) => s + l.amountSats, 0n);
    expect(debit).toBe(credit);

    const seen = new Set<string>();
    const paid = transitionPayment(
      {
        paymentId: 'pay_regtest_ln_2',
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
      idempotencyKey: `settle:pay_regtest_ln_2:LIGHTNING:${orchestrated.merchantInvoice.paymentHash}`,
      journalCode: 'SETTLEMENT_DUAL_LN',
      paymentIntentId: 'pay_regtest_ln_2',
      description: 'Regtest Proof 2 Lightning settlement',
      nodeProof: serializeLightningNodeProof(verified.nodeProof!),
      lines,
    });
    expect(posted.status).toBe('posted');

    const receipt = ledger.getAccount(merchantDirectReceiptCode(merchantId));
    const feeAsset = ledger.getAccount(PLATFORM_ACCOUNT_CODES.FEE_ASSET);
    expect(receipt).toBeTruthy();
    expect(feeAsset).toBeTruthy();

    // Exact satoshi reconciliation from node proofs
    expect(verified.nodeProof!.merchantSettledSats + verified.nodeProof!.feeSettledSats!).toBe(
      merchantAmountSats + feeAmountSats,
    );
  }, 180_000);
});

function readMacaroonHex(node: 'customer' | 'merchant' | 'satoshiflow', kind: 'invoice' | 'admin'): string {
  const candidates = [
    join(dataDir, `lnd-${node}`, 'data', 'chain', 'bitcoin', 'regtest', `${kind}.macaroon`),
    join(dataDir, `lnd-${node}`, 'data', 'chain', 'bitcoin', 'regtest', `${kind}.macaroon`),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      return readFileSync(path).toString('hex');
    }
  }
  throw new Error(
    `Missing ${kind}.macaroon for lnd-${node}. Run: bash scripts/regtest/bootstrap.sh (looked in ${dataDir})`,
  );
}

function readTlsPem(node: 'customer' | 'merchant' | 'satoshiflow'): string {
  const path = join(dataDir, `lnd-${node}`, 'tls.cert');
  if (!existsSync(path)) {
    throw new Error(`Missing tls.cert for lnd-${node} at ${path}`);
  }
  return readFileSync(path, 'utf8');
}

function payInvoiceViaLncli(node: 'customer', paymentRequest: string): void {
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      composeFile,
      'exec',
      '-T',
      `lnd-${node}`,
      'lncli',
      '--network=regtest',
      `--lnddir=/data/lnd-${node}`,
      'payinvoice',
      '--force',
      paymentRequest,
    ],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    },
  );
}
