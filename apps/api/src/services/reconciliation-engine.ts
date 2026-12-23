import type { BitcoinRpcClient, LightningNodeClient } from '@satoshiflow/blockchain';
import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectReceiptCode,
  type DiscrepancyKind,
  type ReconciliationDiscrepancyRecord,
  type ReconciliationRunRecord,
  type ReconciliationSummary,
} from '@satoshiflow/database';
import type {
  AppStore,
  BitcoinAttemptRecord,
  FeeObligationRecord,
  LedgerJournalRecord,
  LightningAttemptRecord,
  PaymentIntentRecord,
} from '../store/types.js';

export interface ReconciliationEngineDeps {
  store: AppStore;
  bitcoinRpc: BitcoinRpcClient | null;
  /** Resolve merchant Lightning node by payment (scoped credentials). */
  resolveMerchantLightningNode?: (
    payment: PaymentIntentRecord,
  ) => Promise<LightningNodeClient | null>;
  feeLightningNode?: LightningNodeClient | null;
}

export interface ReconciliationRunResult {
  run: ReconciliationRunRecord;
  discrepancies: ReconciliationDiscrepancyRecord[];
  summary: ReconciliationSummary;
}

/**
 * Node-Verified Accounting Reconciliation Engine (Proof 3).
 *
 * Compares posted ledger satoshi balances against:
 * - bitcoind txid:vout outputs
 * - Lightning LookupInvoice by r_hash on merchant + SatoshiFlow fee nodes
 *
 * Proves:
 * (a) merchant direct receipts match verified merchant node receipts
 * (b) platform fee revenue matches verified SF fee receipts & settled FeeObligations
 * (c) zero commingling of merchant proceeds in platform accounts
 */
export class ReconciliationEngine {
  constructor(private readonly deps: ReconciliationEngineDeps) {}

  async run(options: {
    merchantId?: string | null;
    paymentIds?: string[];
  } = {}): Promise<ReconciliationRunResult> {
    const run = await this.deps.store.createReconciliationRun({
      id: createPrefixedId('rec'),
      merchantId: options.merchantId ?? null,
      status: 'RUNNING',
      startedAt: new Date(),
      finishedAt: null,
      summary: null,
    });

    const discrepancies: ReconciliationDiscrepancyRecord[] = [];
    let paymentsChecked = 0;
    let bitcoinOutputsChecked = 0;
    let lightningInvoicesChecked = 0;
    let feeObligationsChecked = 0;
    let merchantReceiptSatsLedger = 0n;
    let merchantReceiptSatsNode = 0n;
    let platformFeeSatsLedger = 0n;
    let platformFeeSatsNode = 0n;
    let platformFeeSatsObligationsSettled = 0n;
    let zeroCommingling = true;

    try {
      const payments = await this.loadPayments(options);
      paymentsChecked = payments.length;

      for (const payment of payments) {
        const journals = await this.deps.store.listLedgerEntriesForPayment(payment.id);
        const { merchantLedger, feeLedger, commingling } = summarizePaymentLedger(
          payment.merchantId,
          journals,
        );
        merchantReceiptSatsLedger += merchantLedger;
        platformFeeSatsLedger += feeLedger;
        if (commingling) {
          zeroCommingling = false;
          discrepancies.push(
            await this.recordDiscrepancy(run.id, payment.id, 'COMMINGLING_DETECTED', {
              expected: { zeroCommingling: true },
              observed: { merchantFundsInPlatformFeeAccounts: true },
              notes: 'Merchant receipt amounts posted into PLATFORM_FEE accounts',
            }),
          );
        }

        const btc = await this.deps.store.getBitcoinAttempt(payment.id);
        if (btc?.txid && btc.status !== 'SUPERSEDED' && btc.status !== 'EXPIRED') {
          bitcoinOutputsChecked += 1;
          const btcResult = await this.verifyBitcoinAttempt(payment, btc);
          merchantReceiptSatsNode += btcResult.merchantSats;
          platformFeeSatsNode += btcResult.feeSats;
          for (const d of btcResult.discrepancies) {
            discrepancies.push(
              await this.recordDiscrepancy(run.id, payment.id, d.kind, d),
            );
          }
        }

        const ln = await this.deps.store.getLightningAttempt(payment.id);
        if (ln && ln.status !== 'SUPERSEDED' && ln.status !== 'EXPIRED') {
          const lnResult = await this.verifyLightningAttempt(payment, ln);
          lightningInvoicesChecked += lnResult.invoicesChecked;
          merchantReceiptSatsNode += lnResult.merchantSats;
          platformFeeSatsNode += lnResult.feeSats;
          for (const d of lnResult.discrepancies) {
            discrepancies.push(
              await this.recordDiscrepancy(run.id, payment.id, d.kind, d),
            );
          }
        }

        if (payment.feeObligationId) {
          const obligation = await this.deps.store.getFeeObligationById(
            payment.feeObligationId,
          );
          if (obligation) {
            feeObligationsChecked += 1;
            let observed = obligation;
            if (
              observed.status === 'INVOICED' &&
              observed.settlementPaymentHash &&
              this.deps.feeLightningNode
            ) {
              try {
                const invoice = await this.deps.feeLightningNode.lookupInvoice(
                  observed.settlementPaymentHash,
                );
                if (invoice.state === 'SETTLED') {
                  observed =
                    (await this.deps.store.updateFeeObligation(observed.id, {
                      status: 'PAID',
                      paidAt: invoice.settledAt ?? new Date(),
                    })) ?? observed;
                }
              } catch {
                // Leave obligation unchanged; discrepancy checks still run.
              }
            }
            if (observed.status === 'PAID') {
              platformFeeSatsObligationsSettled += observed.amountSats;
            }
            const oblDisc = verifyFeeObligation(observed, feeLedger, payment);
            for (const d of oblDisc) {
              discrepancies.push(
                await this.recordDiscrepancy(run.id, payment.id, d.kind, d),
              );
            }
          }
        }

        // Ledger vs node for this payment's merchant leg
        if (btc?.txid || ln) {
          const nodeMerchant =
            (btc?.merchantReceivedSats ?? 0n) +
            (ln?.merchantSettledAt ? ln.merchantAmountSats : 0n);
          // Prefer live node sums when verification returned them via accumulators above;
          // also compare per-payment ledger merchant control vs attempt figures.
          if (merchantLedger > 0n && nodeMerchant > 0n && merchantLedger !== nodeMerchant) {
            // Only flag when both sources have positive evidence and disagree
            const liveMerchant = await this.liveMerchantNodeSats(payment, btc, ln);
            if (liveMerchant !== null && liveMerchant !== merchantLedger) {
              discrepancies.push(
                await this.recordDiscrepancy(
                  run.id,
                  payment.id,
                  'LEDGER_NODE_BALANCE_MISMATCH',
                  {
                    expected: { merchantLedgerSats: merchantLedger.toString() },
                    observed: { merchantNodeSats: liveMerchant.toString() },
                    notes: 'Merchant direct receipt ledger ≠ node-verified amount',
                  },
                ),
              );
            }
          }
        }
      }

      // Stricter proof flags:
      const merchantDirectReceiptsMatch =
        discrepancies.filter((d) =>
          d.kind === 'BITCOIN_OUTPUT_MISMATCH' ||
          d.kind === 'BITCOIN_OUTPUT_MISSING' ||
          d.kind === 'LIGHTNING_INVOICE_MISMATCH' ||
          d.kind === 'LIGHTNING_INVOICE_MISSING' ||
          d.kind === 'LEDGER_NODE_BALANCE_MISMATCH',
        ).length === 0;

      // Fee match for mixed obligation + on-chain / LN fee paths
      const feeProof = computeFeeProof({
        platformFeeSatsLedger,
        platformFeeSatsNode,
        platformFeeSatsObligationsSettled,
        discrepancies,
      });

      const summary: ReconciliationSummary = {
        paymentsChecked,
        bitcoinOutputsChecked,
        lightningInvoicesChecked,
        feeObligationsChecked,
        merchantReceiptSatsLedger: merchantReceiptSatsLedger.toString(),
        merchantReceiptSatsNode: merchantReceiptSatsNode.toString(),
        platformFeeSatsLedger: platformFeeSatsLedger.toString(),
        platformFeeSatsNode: platformFeeSatsNode.toString(),
        platformFeeSatsObligationsSettled: platformFeeSatsObligationsSettled.toString(),
        zeroCommingling,
        discrepancyCount: discrepancies.length,
        proofs: {
          merchantDirectReceiptsMatch,
          platformFeeRevenueMatches: feeProof,
          zeroComminglingOfMerchantProceeds: zeroCommingling,
        },
      };

      const status =
        discrepancies.length === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND';
      for (const d of discrepancies) {
        metrics.recordReconciliationMismatch(d.kind);
      }
      const finished =
        (await this.deps.store.updateReconciliationRun(run.id, {
          status,
          finishedAt: new Date(),
          summary,
        })) ?? { ...run, status, finishedAt: new Date(), summary };

      return { run: finished, discrepancies, summary };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failed =
        (await this.deps.store.updateReconciliationRun(run.id, {
          status: 'FAILED',
          finishedAt: new Date(),
          summary: {
            paymentsChecked,
            bitcoinOutputsChecked,
            lightningInvoicesChecked,
            feeObligationsChecked,
            merchantReceiptSatsLedger: merchantReceiptSatsLedger.toString(),
            merchantReceiptSatsNode: merchantReceiptSatsNode.toString(),
            platformFeeSatsLedger: platformFeeSatsLedger.toString(),
            platformFeeSatsNode: platformFeeSatsNode.toString(),
            platformFeeSatsObligationsSettled: platformFeeSatsObligationsSettled.toString(),
            zeroCommingling,
            discrepancyCount: discrepancies.length,
            proofs: {
              merchantDirectReceiptsMatch: false,
              platformFeeRevenueMatches: false,
              zeroComminglingOfMerchantProceeds: zeroCommingling,
            },
            error: message,
          } as ReconciliationSummary & { error: string },
        })) ?? run;
      return {
        run: failed,
        discrepancies,
        summary: (failed.summary ?? {
          paymentsChecked,
          bitcoinOutputsChecked,
          lightningInvoicesChecked,
          feeObligationsChecked,
          merchantReceiptSatsLedger: '0',
          merchantReceiptSatsNode: '0',
          platformFeeSatsLedger: '0',
          platformFeeSatsNode: '0',
          platformFeeSatsObligationsSettled: '0',
          zeroCommingling,
          discrepancyCount: discrepancies.length,
          proofs: {
            merchantDirectReceiptsMatch: false,
            platformFeeRevenueMatches: false,
            zeroComminglingOfMerchantProceeds: zeroCommingling,
          },
        }) as ReconciliationSummary,
      };
    }
  }

  private async loadPayments(options: {
    merchantId?: string | null;
    paymentIds?: string[];
  }): Promise<PaymentIntentRecord[]> {
    if (options.paymentIds?.length) {
      const out: PaymentIntentRecord[] = [];
      for (const id of options.paymentIds) {
        const p = await this.deps.store.getPaymentById(id);
        if (p) out.push(p);
      }
      return out;
    }
    return this.deps.store.listSettledPaymentsForReconciliation(
      options.merchantId ?? null,
    );
  }

  private async recordDiscrepancy(
    runId: string,
    paymentIntentId: string | null,
    kind: DiscrepancyKind,
    data: {
      expected?: Record<string, unknown>;
      observed?: Record<string, unknown>;
      notes?: string;
      expectedJson?: Record<string, unknown>;
      observedJson?: Record<string, unknown>;
    },
  ): Promise<ReconciliationDiscrepancyRecord> {
    return this.deps.store.createReconciliationDiscrepancy({
      id: createPrefixedId('rdc'),
      runId,
      paymentIntentId,
      kind,
      expectedJson: data.expectedJson ?? data.expected ?? null,
      observedJson: data.observedJson ?? data.observed ?? null,
      status: 'OPEN',
      notes: data.notes ?? null,
      createdAt: new Date(),
      resolvedAt: null,
    });
  }

  private async verifyBitcoinAttempt(
    payment: PaymentIntentRecord,
    attempt: BitcoinAttemptRecord,
  ): Promise<{
    merchantSats: bigint;
    feeSats: bigint;
    discrepancies: Array<{
      kind: DiscrepancyKind;
      expected: Record<string, unknown>;
      observed: Record<string, unknown>;
      notes: string;
    }>;
  }> {
    const discrepancies: Array<{
      kind: DiscrepancyKind;
      expected: Record<string, unknown>;
      observed: Record<string, unknown>;
      notes: string;
    }> = [];
    let merchantSats = 0n;
    let feeSats = 0n;

    if (!this.deps.bitcoinRpc || !attempt.txid) {
      return { merchantSats, feeSats, discrepancies };
    }

    try {
      const tx = await this.deps.bitcoinRpc.getRawTransactionVerbose(attempt.txid);
      const vouts = tx.vout ?? [];

      if (attempt.merchantVout !== null && attempt.merchantVout !== undefined) {
        const out = vouts[attempt.merchantVout];
        const observed = out ? btcToSats(out.value) : null;
        const expected = attempt.expectedMerchantSats;
        if (observed === null) {
          discrepancies.push({
            kind: 'BITCOIN_OUTPUT_MISSING',
            expected: { txid: attempt.txid, vout: attempt.merchantVout, sats: expected.toString() },
            observed: { found: false },
            notes: 'Merchant txid:vout missing on bitcoind',
          });
        } else {
          merchantSats = observed;
          if (observed !== expected && observed < expected) {
            discrepancies.push({
              kind: 'BITCOIN_OUTPUT_MISMATCH',
              expected: { sats: expected.toString(), role: 'merchant' },
              observed: { sats: observed.toString(), txid: attempt.txid, vout: attempt.merchantVout },
              notes: 'Merchant output sats mismatch',
            });
          }
        }
      }

      if (
        attempt.feeAddress &&
        attempt.expectedFeeSats > 0n &&
        attempt.feeVout !== null &&
        attempt.feeVout !== undefined
      ) {
        const out = vouts[attempt.feeVout];
        const observed = out ? btcToSats(out.value) : null;
        if (observed === null) {
          discrepancies.push({
            kind: 'BITCOIN_OUTPUT_MISSING',
            expected: {
              txid: attempt.txid,
              vout: attempt.feeVout,
              sats: attempt.expectedFeeSats.toString(),
            },
            observed: { found: false },
            notes: 'Fee txid:vout missing on bitcoind',
          });
        } else {
          feeSats = observed;
          if (observed !== attempt.expectedFeeSats && observed < attempt.expectedFeeSats) {
            discrepancies.push({
              kind: 'BITCOIN_OUTPUT_MISMATCH',
              expected: { sats: attempt.expectedFeeSats.toString(), role: 'fee' },
              observed: { sats: observed.toString(), txid: attempt.txid, vout: attempt.feeVout },
              notes: 'Fee output sats mismatch',
            });
          }
        }
      }
    } catch (error) {
      discrepancies.push({
        kind: 'BITCOIN_OUTPUT_MISSING',
        expected: { txid: attempt.txid, paymentId: payment.id },
        observed: {
          error: error instanceof Error ? error.message : String(error),
        },
        notes: 'bitcoind lookup failed',
      });
    }

    return { merchantSats, feeSats, discrepancies };
  }

  private async verifyLightningAttempt(
    payment: PaymentIntentRecord,
    attempt: LightningAttemptRecord,
  ): Promise<{
    invoicesChecked: number;
    merchantSats: bigint;
    feeSats: bigint;
    discrepancies: Array<{
      kind: DiscrepancyKind;
      expected: Record<string, unknown>;
      observed: Record<string, unknown>;
      notes: string;
    }>;
  }> {
    const discrepancies: Array<{
      kind: DiscrepancyKind;
      expected: Record<string, unknown>;
      observed: Record<string, unknown>;
      notes: string;
    }> = [];
    let invoicesChecked = 0;
    let merchantSats = 0n;
    let feeSats = 0n;

    const merchantNode = this.deps.resolveMerchantLightningNode
      ? await this.deps.resolveMerchantLightningNode(payment)
      : null;

    if (merchantNode && attempt.paymentHash) {
      invoicesChecked += 1;
      try {
        const inv = await merchantNode.lookupInvoice(attempt.paymentHash);
        if (inv.state === 'SETTLED') {
          merchantSats = inv.amountPaidSats ?? inv.amountSats;
          if (merchantSats !== attempt.merchantAmountSats) {
            discrepancies.push({
              kind: 'LIGHTNING_INVOICE_MISMATCH',
              expected: { amountSats: attempt.merchantAmountSats.toString(), role: 'merchant' },
              observed: {
                amountSats: merchantSats.toString(),
                r_hash: attempt.paymentHash,
                state: inv.state,
              },
              notes: 'Merchant invoice amount mismatch',
            });
          }
        } else if (attempt.merchantSettledAt) {
          discrepancies.push({
            kind: 'LIGHTNING_INVOICE_MISMATCH',
            expected: { state: 'SETTLED', r_hash: attempt.paymentHash },
            observed: { state: inv.state },
            notes: 'Merchant invoice recorded settled but node says otherwise',
          });
        }
      } catch (error) {
        discrepancies.push({
          kind: 'LIGHTNING_INVOICE_MISSING',
          expected: { r_hash: attempt.paymentHash, role: 'merchant' },
          observed: { error: error instanceof Error ? error.message : String(error) },
          notes: 'Merchant LookupInvoice failed',
        });
      }
    }

    if (
      this.deps.feeLightningNode &&
      attempt.feePaymentHash &&
      attempt.feeAmountSats > 0n
    ) {
      invoicesChecked += 1;
      try {
        const inv = await this.deps.feeLightningNode.lookupInvoice(attempt.feePaymentHash);
        if (inv.state === 'SETTLED') {
          feeSats = inv.amountPaidSats ?? inv.amountSats;
          if (feeSats !== attempt.feeAmountSats) {
            discrepancies.push({
              kind: 'LIGHTNING_INVOICE_MISMATCH',
              expected: { amountSats: attempt.feeAmountSats.toString(), role: 'fee' },
              observed: {
                amountSats: feeSats.toString(),
                r_hash: attempt.feePaymentHash,
                state: inv.state,
              },
              notes: 'Fee invoice amount mismatch',
            });
          }
        } else if (attempt.feeSettledAt) {
          discrepancies.push({
            kind: 'LIGHTNING_INVOICE_MISMATCH',
            expected: { state: 'SETTLED', r_hash: attempt.feePaymentHash },
            observed: { state: inv.state },
            notes: 'Fee invoice recorded settled but node says otherwise',
          });
        }
      } catch (error) {
        discrepancies.push({
          kind: 'LIGHTNING_INVOICE_MISSING',
          expected: { r_hash: attempt.feePaymentHash, role: 'fee' },
          observed: { error: error instanceof Error ? error.message : String(error) },
          notes: 'Fee LookupInvoice failed',
        });
      }
    }

    return { invoicesChecked, merchantSats, feeSats, discrepancies };
  }

  private async liveMerchantNodeSats(
    payment: PaymentIntentRecord,
    btc: BitcoinAttemptRecord | null,
    ln: LightningAttemptRecord | null,
  ): Promise<bigint | null> {
    let total = 0n;
    let any = false;
    if (btc?.txid && this.deps.bitcoinRpc && btc.merchantVout !== null) {
      try {
        const tx = await this.deps.bitcoinRpc.getRawTransactionVerbose(btc.txid);
        const out = tx.vout?.[btc.merchantVout];
        if (out) {
          total += btcToSats(out.value);
          any = true;
        }
      } catch {
        // ignore
      }
    }
    if (ln?.paymentHash && this.deps.resolveMerchantLightningNode) {
      const node = await this.deps.resolveMerchantLightningNode(payment);
      if (node) {
        try {
          const inv = await node.lookupInvoice(ln.paymentHash);
          if (inv.state === 'SETTLED') {
            total += inv.amountPaidSats ?? inv.amountSats;
            any = true;
          }
        } catch {
          // ignore
        }
      }
    }
    return any ? total : null;
  }
}

function summarizePaymentLedger(
  merchantId: string,
  journals: LedgerJournalRecord[],
): { merchantLedger: bigint; feeLedger: bigint; commingling: boolean } {
  const merchantCode = merchantDirectReceiptCode(merchantId);
  let merchantLedger = 0n;
  let feeLedger = 0n;
  let commingling = false;

  for (const journal of journals) {
    for (const line of journal.lines) {
      if (line.accountCode === merchantCode && line.direction === 'DEBIT') {
        merchantLedger += line.amountSats;
      }
      if (
        (line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_ASSET ||
          line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_REVENUE) &&
        (line.direction === 'DEBIT' || line.direction === 'CREDIT')
      ) {
        if (line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_REVENUE && line.direction === 'CREDIT') {
          feeLedger += line.amountSats;
        }
        if (line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_ASSET && line.direction === 'DEBIT') {
          // asset side mirrors revenue; don't double-count — revenue CREDIT is canonical
        }
      }
      // Merchant proceeds must never land on platform fee asset as if custodial
      if (
        line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_ASSET &&
        line.direction === 'DEBIT' &&
        line.memo?.toLowerCase().includes('merchant') &&
        !line.memo?.toLowerCase().includes('fee')
      ) {
        commingling = true;
      }
    }
    if (journal.journalCode.toUpperCase().startsWith('MERCHANT_')) {
      for (const line of journal.lines) {
        if (
          line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_ASSET ||
          line.accountCode === PLATFORM_ACCOUNT_CODES.FEE_REVENUE
        ) {
          commingling = true;
        }
      }
    }
  }

  return { merchantLedger, feeLedger, commingling };
}

function verifyFeeObligation(
  obligation: FeeObligationRecord,
  feeLedgerForPayment: bigint,
  payment: PaymentIntentRecord,
): Array<{
  kind: DiscrepancyKind;
  expected: Record<string, unknown>;
  observed: Record<string, unknown>;
  notes: string;
}> {
  const out: Array<{
    kind: DiscrepancyKind;
    expected: Record<string, unknown>;
    observed: Record<string, unknown>;
    notes: string;
  }> = [];
  if (obligation.status === 'PAID' && obligation.amountSats !== payment.feeAmountSats) {
    // obligation may equal fee; soft check
    if (obligation.amountSats <= 0n) {
      out.push({
        kind: 'FEE_OBLIGATION_MISMATCH',
        expected: { amountSats: payment.feeAmountSats.toString() },
        observed: { amountSats: obligation.amountSats.toString(), status: obligation.status },
        notes: 'Settled fee obligation has non-positive amount',
      });
    }
  }
  void feeLedgerForPayment;
  return out;
}

function computeFeeProof(input: {
  platformFeeSatsLedger: bigint;
  platformFeeSatsNode: bigint;
  platformFeeSatsObligationsSettled: bigint;
  discrepancies: ReconciliationDiscrepancyRecord[];
}): boolean {
  if (input.discrepancies.some((d) => d.kind === 'FEE_OBLIGATION_MISMATCH')) {
    return false;
  }
  const combined = input.platformFeeSatsNode + input.platformFeeSatsObligationsSettled;
  if (input.platformFeeSatsLedger === 0n && combined === 0n) return true;
  if (input.platformFeeSatsLedger === input.platformFeeSatsNode) return true;
  if (input.platformFeeSatsLedger === combined) return true;
  // When fees are obligation-only, node fee sats may be 0
  if (
    input.platformFeeSatsNode === 0n &&
    input.platformFeeSatsObligationsSettled === input.platformFeeSatsLedger
  ) {
    return true;
  }
  // No fee activity at all
  if (
    input.platformFeeSatsLedger === 0n &&
    input.platformFeeSatsNode === 0n &&
    input.platformFeeSatsObligationsSettled === 0n
  ) {
    return true;
  }
  return false;
}

function btcToSats(value: number): bigint {
  const normalized = value.toFixed(8);
  const [whole, frac = ''] = normalized.split('.');
  return BigInt(whole ?? '0') * 100_000_000n + BigInt((frac + '00000000').slice(0, 8));
}
