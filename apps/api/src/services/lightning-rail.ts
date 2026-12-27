import {
  ClnClient,
  LndClient,
  assertLeastPrivilegeCredentials,
  createFeeObligationSettlementInvoice,
  normalizeLightningFeeMode,
  orchestrateLightningInvoices,
  type LightningNodeClient,
} from '@satoshiflow/blockchain';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import type {
  AppStore,
  FeeObligationRecord,
  LightningAttemptRecord,
  PaymentIntentRecord,
} from '../store/types.js';
import { decryptAesGcm } from '../lib/crypto.js';

export interface LightningRailConfig {
  /** SatoshiFlow platform fee node (required for dual-invoice + fee obligation settle). */
  feeNode: LightningNodeClient | null;
  encryptionKey: string;
  invoiceExpirySeconds: number;
  watchQueue?: {
    add: (name: string, data: LightningWatchJobPayload, opts?: object) => Promise<unknown>;
  } | null;
  /**
   * Optional lab override: build merchant node from env instead of wallet config.
   * Production always uses encrypted merchant credentials from wallet config.
   */
  labMerchantNode?: LightningNodeClient | null;
  /** Optional PEM CA for merchant LND TLS (regtest self-signed certs). */
  tlsCertPem?: string;
  /** TLS verification flag; keep true when a CA PEM is provided. */
  rejectUnauthorized?: boolean;
}

export interface LightningWatchJobPayload {
  paymentId: string;
  merchantId: string;
  merchantPaymentHash: string;
  feePaymentHash: string | null;
}

/**
 * Provisions non-custodial Lightning invoices on merchant (+ optional fee) nodes.
 * Never fakes a single BOLT11 split across two unrelated pubkeys.
 */
export class LightningRailService {
  constructor(
    private readonly store: AppStore,
    private readonly config: LightningRailConfig,
  ) {}

  async provisionLightningInstructions(input: {
    payment: PaymentIntentRecord;
  }): Promise<{
    payment: PaymentIntentRecord;
    attempt: LightningAttemptRecord | null;
  }> {
    const merchantNode = await this.resolveMerchantNode(input.payment.merchantId);
    if (!merchantNode) {
      return { payment: input.payment, attempt: null };
    }

    const feeMode = normalizeLightningFeeMode(input.payment.lightningFeeStrategy);
    let feeObligationId = input.payment.feeObligationId;

    // Ensure FeeObligation exists for merchant-paid periodic Lightning.
    if (feeMode === 'MERCHANT_PAID_PERIODIC' && input.payment.feeAmountSats > 0n) {
      if (!feeObligationId) {
        const obligation = await this.store.createFeeObligation({
          id: createPrefixedId('fob'),
          merchantId: input.payment.merchantId,
          paymentIntentId: input.payment.id,
          amountSats: input.payment.feeAmountSats,
          feeMsats: input.payment.feeMsats,
          status: 'OPEN',
          reason: 'LIGHTNING_MERCHANT_PAID_PERIODIC',
          dueAt: null,
          paidAt: null,
          apiKeyId: input.payment.apiKeyId,
          apiKeyLabel: input.payment.apiKeyLabel,
          apiKeyBusinessName: input.payment.apiKeyBusinessName,
        });
        feeObligationId = obligation.id;
        metrics.recordFeeObligation('accrued');
      }
    }

    const orchestrated = await orchestrateLightningInvoices({
      paymentId: input.payment.id,
      checkoutUrl: input.payment.checkoutUrl ?? `https://checkout.local/pay/${input.payment.id}`,
      merchantAmountSats: input.payment.merchantAmountSats,
      feeAmountSats: input.payment.feeAmountSats,
      feeMode: input.payment.lightningFeeStrategy,
      expirySeconds: this.config.invoiceExpirySeconds,
      merchantNode,
      feeNode: feeMode === 'CUSTOMER_DUAL_INVOICE' ? this.config.feeNode : null,
      feeObligationId,
    });

    const attempt = await this.store.createLightningAttempt({
      id: `lta_${input.payment.id}`,
      paymentIntentId: input.payment.id,
      paymentRequest: orchestrated.merchantInvoice.paymentRequest,
      paymentHash: orchestrated.merchantInvoice.paymentHash,
      merchantAmountSats: input.payment.merchantAmountSats,
      merchantSettledAt: null,
      feePaymentRequest: orchestrated.feeInvoice?.paymentRequest ?? null,
      feePaymentHash: orchestrated.feeInvoice?.paymentHash ?? null,
      feeAmountSats:
        feeMode === 'CUSTOMER_DUAL_INVOICE' ? input.payment.feeAmountSats : 0n,
      feeSettledAt: null,
      merchantNodePubkey: orchestrated.merchantNodePubkey,
      feeNodePubkey: orchestrated.feeNodePubkey,
      feeMode,
      status:
        feeMode === 'MERCHANT_PAID_PERIODIC'
          ? 'MERCHANT_INVOICE_OPEN'
          : 'MERCHANT_INVOICE_OPEN',
    });

    const payment =
      (await this.store.patchPayment(input.payment.merchantId, input.payment.id, {
        lightningMerchantInvoice: orchestrated.merchantInvoice.paymentRequest,
        lightningFeeInvoice: orchestrated.feeInvoice?.paymentRequest ?? null,
        lightningMerchantPaymentHash: orchestrated.merchantInvoice.paymentHash,
        lightningFeePaymentHash: orchestrated.feeInvoice?.paymentHash ?? null,
        lightningMerchantNodePubkey: orchestrated.merchantNodePubkey,
        lightningFeeNodePubkey: orchestrated.feeNodePubkey,
        feeObligationId: orchestrated.feeObligationId,
        feePaymentStatus:
          feeMode === 'MERCHANT_PAID_PERIODIC'
            ? 'FEE_OBLIGATION_RECORDED'
            : input.payment.feePaymentStatus,
      })) ?? input.payment;

    if (this.config.watchQueue) {
      await this.config.watchQueue.add(
        'poll-invoice',
        {
          paymentId: payment.id,
          merchantId: payment.merchantId,
          merchantPaymentHash: orchestrated.merchantInvoice.paymentHash,
          feePaymentHash: orchestrated.feeInvoice?.paymentHash ?? null,
        },
        {
          jobId: `ln-${orchestrated.merchantInvoice.paymentHash}`,
          repeat: { every: 3_000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    }

    return { payment, attempt };
  }

  async getLightningDetails(merchantId: string, paymentId: string) {
    const payment = await this.store.getPayment(merchantId, paymentId);
    if (!payment) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    const attempt = await this.store.getLightningAttempt(paymentId);
    const mode = normalizeLightningFeeMode(payment.lightningFeeStrategy);
    const dual = mode === 'CUSTOMER_DUAL_INVOICE';

    return {
      payment_id: payment.id,
      status: payment.status,
      mode,
      checkout_url: payment.checkoutUrl,
      independent_invoices: (dual ? 2 : 1) as 1 | 2,
      customer_wallet_payments: (dual ? 2 : 1) as 1 | 2,
      fake_single_payment_split: false as const,
      merchant: {
        payment_request:
          attempt?.paymentRequest ?? payment.lightningMerchantInvoice,
        payment_hash:
          attempt?.paymentHash ?? payment.lightningMerchantPaymentHash,
        node_pubkey:
          attempt?.merchantNodePubkey ?? payment.lightningMerchantNodePubkey,
        amount_sats: payment.merchantAmountSats.toString(),
        status: attempt?.merchantSettledAt
          ? 'CONFIRMED'
          : attempt?.status ?? payment.merchantPaymentStatus,
      },
      fee: {
        payment_request: attempt?.feePaymentRequest ?? payment.lightningFeeInvoice,
        payment_hash: attempt?.feePaymentHash ?? payment.lightningFeePaymentHash,
        node_pubkey: attempt?.feeNodePubkey ?? payment.lightningFeeNodePubkey,
        amount_sats: payment.feeAmountSats.toString(),
        status: dual
          ? attempt?.feeSettledAt
            ? 'CONFIRMED'
            : 'UNPAID'
          : payment.feeObligationId
            ? 'BILLED_PERIODIC'
            : payment.feePaymentStatus,
        obligation_id: dual ? null : payment.feeObligationId,
      },
    };
  }

  async settleFeeObligationInvoice(
    merchantId: string,
    feeObligationId: string,
    options?: { memo?: string; expirySeconds?: number },
  ): Promise<{
    obligation: FeeObligationRecord;
    paymentRequest: string;
    paymentHash: string;
    feeNodePubkey: string;
  }> {
    if (!this.config.feeNode) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: 'SatoshiFlow fee Lightning node is not configured',
      });
    }

    const obligation = await this.store.getFeeObligation(merchantId, feeObligationId);
    if (!obligation) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Fee obligation not found' });
    }
    if (obligation.status === 'PAID' || obligation.status === 'CANCELLED') {
      throw new SatoshiFlowError({
        code: 'INVALID_STATE_TRANSITION',
        message: `Cannot settle fee obligation in status ${obligation.status}`,
      });
    }

    const { invoice, feeNodePubkey } = await createFeeObligationSettlementInvoice({
      feeNode: this.config.feeNode,
      feeObligationId: obligation.id,
      amountSats: obligation.amountSats,
      ...(options?.memo !== undefined ? { memo: options.memo } : {}),
      ...(options?.expirySeconds !== undefined
        ? { expirySeconds: options.expirySeconds }
        : {}),
    });

    const updated = await this.store.updateFeeObligation(obligation.id, {
      status: 'INVOICED',
      settlementPaymentHash: invoice.paymentHash,
    });

    return {
      obligation: updated ?? obligation,
      paymentRequest: invoice.paymentRequest,
      paymentHash: invoice.paymentHash,
      feeNodePubkey,
    };
  }

  /**
   * Mark a fee obligation PAID only after the fee node reports the settlement
   * invoice as SETTLED. Never marks payment from client assertion alone.
   */
  async refreshFeeObligationSettlement(
    merchantId: string,
    feeObligationId: string,
  ): Promise<FeeObligationRecord> {
    if (!this.config.feeNode) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: 'SatoshiFlow fee Lightning node is not configured',
      });
    }
    const obligation = await this.store.getFeeObligation(merchantId, feeObligationId);
    if (!obligation) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Fee obligation not found' });
    }
    if (obligation.status === 'PAID') {
      return obligation;
    }
    if (obligation.status !== 'INVOICED' || !obligation.settlementPaymentHash) {
      throw new SatoshiFlowError({
        code: 'INVALID_STATE_TRANSITION',
        message: 'Fee obligation has no settlement invoice to verify',
      });
    }
    const invoice = await this.config.feeNode.lookupInvoice(obligation.settlementPaymentHash);
    if (invoice.state !== 'SETTLED') {
      return obligation;
    }
    const paid = await this.store.updateFeeObligation(obligation.id, {
      status: 'PAID',
      paidAt: invoice.settledAt ?? new Date(),
    });
    return paid ?? obligation;
  }

  private async resolveMerchantNode(
    merchantId: string,
  ): Promise<LightningNodeClient | null> {
    if (this.config.labMerchantNode) {
      return this.config.labMerchantNode;
    }

    const wallet = await this.store.getWalletConfig(merchantId);
    if (!wallet?.lightningEndpoint || !wallet.lightningSecretRef) {
      return null;
    }

    const credential = decryptAesGcm(wallet.lightningSecretRef, this.config.encryptionKey);
    const implementation = (wallet.lightningImplementation ?? 'LND').toUpperCase();

    assertLeastPrivilegeCredentials({
      implementation: implementation === 'CLN' ? 'CLN' : 'LND',
      credential,
      credentialLabel: 'merchant-wallet-credential',
      declaredPermissions:
        implementation === 'CLN'
          ? ['getinfo', 'invoice', 'listinvoices', 'decode']
          : ['invoices:read', 'invoices:write', 'info:read', 'offchain:read'],
    });

    const rejectUnauthorized = this.config.rejectUnauthorized ?? true;
    const tlsCertPem = this.config.tlsCertPem;

    if (implementation === 'CLN') {
      return new ClnClient({
        implementation: 'CLN',
        endpoint: wallet.lightningEndpoint,
        credential,
        ...(tlsCertPem !== undefined ? { tlsCertPem } : {}),
        rejectUnauthorized,
        declaredPermissions: ['getinfo', 'invoice', 'listinvoices', 'decode'],
      });
    }

    return new LndClient({
      implementation: 'LND',
      endpoint: wallet.lightningEndpoint,
      credential,
      ...(tlsCertPem !== undefined ? { tlsCertPem } : {}),
      rejectUnauthorized,
      declaredPermissions: [
        'invoices:read',
        'invoices:write',
        'info:read',
        'offchain:read',
      ],
    });
  }
}

/** Build a fee-node client from env-style config (used by API bootstrap). */
export function buildLndNodeClient(input: {
  endpoint: string;
  macaroonHex: string;
  tlsCertPem?: string;
  rejectUnauthorized?: boolean;
  label?: string;
}): LndClient {
  return new LndClient({
    implementation: 'LND',
    endpoint: input.endpoint,
    credential: input.macaroonHex,
    ...(input.tlsCertPem !== undefined ? { tlsCertPem: input.tlsCertPem } : {}),
    rejectUnauthorized: input.rejectUnauthorized ?? true,
    credentialLabel: input.label ?? 'scoped-invoice.macaroon',
    declaredPermissions: [
      'invoices:read',
      'invoices:write',
      'info:read',
      'offchain:read',
    ],
  });
}
