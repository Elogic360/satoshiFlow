import {
  canTransitionPayment,
  isCustomerDualInvoiceStrategy,
  SatoshiFlowError,
  type PaymentStatus,
} from '@satoshiflow/contracts';
import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import {
  calculateFeeMsats,
  planOnChainFeeSplit,
  resolveRequiredConfirmations,
  satsToMsats,
  type OutputScriptType,
} from '@satoshiflow/money';
import type { CreatePaymentRequest, PaymentResponse } from '@satoshiflow/validation';
import type {
  ApiKeyAttributionFields,
  AppStore,
  BitcoinAttemptRecord,
  FeeObligationRecord,
  PaymentIntentRecord,
} from '../store/types.js';
import { UNATTRIBUTED_API_KEY } from '../lib/api-key-attribution.js';
import {
  fiatMinorToSats,
  parseFiatAmountToMinor,
  type ExchangeRateService,
} from './exchange-rate.js';
import type { BitcoinRailService } from './bitcoin-rail.js';
import type { LightningRailService } from './lightning-rail.js';

export interface PaymentServiceOptions {
  feeBps: number;
  minOnchainFeeSats: bigint;
  checkoutBaseUrl: string;
  /** Global config floor; amount tier may raise this (never lower). */
  requiredConfirmations?: number;
}

export class PaymentService {
  constructor(
    private readonly store: AppStore,
    private readonly rates: ExchangeRateService,
    private readonly options: PaymentServiceOptions,
    private readonly bitcoinRail: BitcoinRailService | null = null,
    private readonly lightningRail: LightningRailService | null = null,
  ) {}

  async create(
    merchantId: string,
    input: CreatePaymentRequest,
    idempotencyKey: string,
    attribution: ApiKeyAttributionFields = UNATTRIBUTED_API_KEY,
  ): Promise<PaymentResponse> {
    // Idempotent replay / conflict is enforced by the Idempotency-Key middleware
    // (exact payload hash). Do not short-circuit here on key alone.
    void idempotencyKey;

    const wallet = await this.store.getWalletConfig(merchantId);
    const scriptType: OutputScriptType = wallet?.preferredScriptType ?? 'P2WPKH';

    let merchantSats: bigint;
    let fiatAmountMinor: bigint | null = null;
    let exchangeRateMinorPerBtc: bigint | null = null;
    let quoteId: string | null = null;
    let quoteExpiresAt: Date | null = null;

    if (input.amountSats) {
      merchantSats = BigInt(input.amountSats);
    } else {
      if (!input.amount) {
        throw new SatoshiFlowError({
          code: 'INVALID_ARGUMENT',
          message: 'Either amount or amountSats is required',
        });
      }
      const quote = await this.rates.getQuote(input.currency);
      fiatAmountMinor = parseFiatAmountToMinor(input.amount, input.currency);
      exchangeRateMinorPerBtc = quote.minorUnitsPerBtc;
      merchantSats = fiatMinorToSats(fiatAmountMinor, quote.minorUnitsPerBtc);
      if (merchantSats <= 0n) {
        throw new SatoshiFlowError({
          code: 'INVALID_ARGUMENT',
          message: 'Converted satoshi amount must be positive',
        });
      }
      quoteId = createPrefixedId('quo');
      quoteExpiresAt = quote.expiresAt;
    }

    const plan = planOnChainFeeSplit({
      merchantSats,
      feeMode: input.feeMode,
      feeBps: this.options.feeBps,
      feeScriptType: scriptType,
      minOnchainFeeSats: this.options.minOnchainFeeSats,
      walletSupportsMultiOutput: input.walletSupportsMultiOutput,
    });

    const paymentId = createPrefixedId('pay');
    const feeMsats = calculateFeeMsats(satsToMsats(plan.merchantSats), plan.feeBps);

    const wantsLightning =
      input.railPreference === 'LIGHTNING' || input.railPreference === 'AUTO';
    const lightningDualCustomerPays =
      input.railPreference === 'LIGHTNING' &&
      input.feeMode === 'CUSTOMER_PAYS' &&
      isCustomerDualInvoiceStrategy(input.lightningFeeStrategy) &&
      plan.feeSats > 0n;
    const lightningPeriodic =
      wantsLightning &&
      input.lightningFeeStrategy === 'MERCHANT_PAID_PERIODIC' &&
      plan.feeSats > 0n;

    const totalAmountSats = lightningDualCustomerPays
      ? plan.merchantSats + plan.feeSats
      : plan.totalAmountSats;
    const requiredConfirmations = resolveRequiredConfirmations(
      totalAmountSats > plan.merchantSats ? totalAmountSats : plan.merchantSats,
      null,
      this.options.requiredConfirmations ?? 1,
    );

    // Persist PaymentIntent BEFORE FeeObligation so Postgres FK
    // FeeObligation_paymentIntentId_fkey never fails on MERCHANT_PAID_PERIODIC.
    const needsFeeObligation =
      ((plan.kind === 'MERCHANT_PAID_PERIODIC' && plan.feeSats > 0n) || lightningPeriodic) &&
      !lightningDualCustomerPays;

    const now = new Date();
    const expiresAt = quoteExpiresAt ?? new Date(now.getTime() + 30 * 60 * 1000);
    const checkoutUrl = `${this.options.checkoutBaseUrl.replace(/\/$/, '')}/pay/${paymentId}`;

    const paymentInput = {
      id: paymentId,
      merchantId,
      status: 'PAYMENT_READY' as const,
      rail: input.railPreference,
      feeMode: input.feeMode,
      lightningFeeStrategy: input.lightningFeeStrategy,
      merchantAmountSats: plan.merchantSats,
      feeAmountSats: plan.feeSats,
      totalAmountSats,
      feeBps: plan.feeBps,
      feeMsats,
      requiredConfirmations,
      merchantPaymentStatus: 'PENDING' as const,
      feePaymentStatus: 'PENDING' as const,
      settlementStatus: 'PAYMENT_READY' as const,
      fiatAmountMinor,
      fiatCurrency: input.currency.toUpperCase(),
      exchangeRateMinorPerBtc,
      quoteId,
      quoteExpiresAt,
      idempotencyKey,
      externalOrderId: input.externalOrderId ?? null,
      metadata: {
        ...(input.metadata ?? {}),
        ...(input.storeId ? { storeId: input.storeId } : {}),
      },
      checkoutUrl,
      expiresAt,
      planKind: plan.kind,
      feeBelowDust: plan.feeBelowDust,
      dustThresholdSats: plan.dustThresholdSats,
      feeObligationId: null as string | null,
      merchantAddress: null,
      feeAddress: null,
      onchainUri: null,
      lightningMerchantInvoice: null,
      lightningFeeInvoice: null,
      lightningMerchantPaymentHash: null,
      lightningFeePaymentHash: null,
      lightningMerchantNodePubkey: null,
      lightningFeeNodePubkey: null,
      apiKeyId: attribution.apiKeyId,
      apiKeyLabel: attribution.apiKeyLabel,
      apiKeyBusinessName: attribution.apiKeyBusinessName,
    };

    const feeObligationInput = needsFeeObligation
      ? {
          id: createPrefixedId('fob'),
          merchantId,
          paymentIntentId: paymentId,
          amountSats: plan.feeSats,
          feeMsats,
          status: 'OPEN' as const,
          reason: resolveObligationReason(plan.reason, input),
          dueAt: null,
          paidAt: null,
          apiKeyId: attribution.apiKeyId,
          apiKeyLabel: attribution.apiKeyLabel,
          apiKeyBusinessName: attribution.apiKeyBusinessName,
        }
      : null;

    let record = (
      await this.store.createPaymentWithFeeObligation(paymentInput, feeObligationInput)
    ).payment;
    if (needsFeeObligation) {
      metrics.recordFeeObligation('accrued');
    }

    if (
      this.bitcoinRail &&
      (input.railPreference === 'ONCHAIN' || input.railPreference === 'AUTO')
    ) {
      const provisioned = await this.bitcoinRail.provisionOnchainInstructions({
        payment: record,
        walletSupportsMultiOutput: input.walletSupportsMultiOutput,
      });
      record = provisioned.payment;
    } else if (wallet?.onchainDescriptor) {
      // Fallback without rail service: still bump index for uniqueness
      const derivationIndex = await this.store.allocateDerivationIndex(merchantId);
      const merchantAddress = `bcrt1q${paymentId.slice(-20)}${String(derivationIndex).padStart(4, '0')}`;
      const feeAddress =
        plan.kind === 'DUAL_OUTPUT' ? `bcrt1qfee${paymentId.slice(-24)}` : null;
      const onchainUri = `bitcoin:${merchantAddress}?amount=${formatSatsAsBtc(plan.merchantSats)}`;
      record =
        (await this.store.patchPayment(merchantId, paymentId, {
          merchantAddress,
          feeAddress,
          onchainUri,
        })) ?? record;
    }

    if (
      this.lightningRail &&
      (input.railPreference === 'LIGHTNING' || input.railPreference === 'AUTO')
    ) {
      const provisioned = await this.lightningRail.provisionLightningInstructions({
        payment: record,
      });
      record = provisioned.payment;
    }

    return toPaymentResponse(record);
  }

  async get(
    merchantId: string,
    paymentId: string,
    options?: { apiKeyId?: string },
  ): Promise<PaymentResponse> {
    const payment = await this.store.getPayment(merchantId, paymentId);
    if (!payment || (options?.apiKeyId && payment.apiKeyId !== options.apiKeyId)) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    const bitcoin = await this.store.getBitcoinAttempt(paymentId);
    return toPaymentResponse(payment, bitcoin);
  }

  async list(
    merchantId: string,
    options: { cursor?: string; limit: number; status?: PaymentStatus; apiKeyId?: string },
  ): Promise<{ data: PaymentResponse[]; next_cursor: string | null }> {
    const page = await this.store.listPayments(merchantId, options);
    return {
      data: page.items.map((payment) => toPaymentResponse(payment)),
      next_cursor: page.nextCursor,
    };
  }

  async cancel(
    merchantId: string,
    paymentId: string,
    options?: { apiKeyId?: string },
  ): Promise<{
    id: string;
    status: PaymentStatus;
    previous_status: PaymentStatus;
  }> {
    const payment = await this.store.getPayment(merchantId, paymentId);
    if (!payment || (options?.apiKeyId && payment.apiKeyId !== options.apiKeyId)) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    if (!canTransitionPayment(payment.status, 'FAILED')) {
      throw new SatoshiFlowError({
        code: 'INVALID_STATE_TRANSITION',
        message: `Cannot cancel payment in status ${payment.status}`,
        details: { from: payment.status, to: 'FAILED' },
      });
    }
    const updated = await this.store.updatePaymentStatus(merchantId, paymentId, 'FAILED');
    if (!updated) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    return {
      id: updated.id,
      status: updated.status,
      previous_status: payment.status,
    };
  }
}

function resolveObligationReason(
  planReason: 'FEE_BELOW_DUST' | 'WALLET_NO_MULTI_OUTPUT' | undefined,
  input: CreatePaymentRequest,
): FeeObligationRecord['reason'] {
  if (input.feeMode === 'MERCHANT_PAYS') {
    return 'MERCHANT_PAYS_POLICY';
  }
  if (input.lightningFeeStrategy === 'MERCHANT_PAID_PERIODIC' && input.railPreference === 'LIGHTNING') {
    return 'LIGHTNING_MERCHANT_PAID_PERIODIC';
  }
  if (planReason === 'WALLET_NO_MULTI_OUTPUT') {
    return 'ONCHAIN_WALLET_NO_MULTI_OUTPUT';
  }
  return 'ONCHAIN_FEE_SUB_DUST';
}

function formatSatsAsBtc(sats: bigint): string {
  const whole = sats / 100_000_000n;
  const frac = (sats % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

export function toPaymentResponse(
  payment: PaymentIntentRecord,
  bitcoin: BitcoinAttemptRecord | null = null,
): PaymentResponse {
  return {
    id: payment.id,
    status: payment.status,
    rail: payment.rail,
    fee_mode: payment.feeMode,
    lightning_fee_strategy: payment.lightningFeeStrategy,
    merchant_payment_status: payment.merchantPaymentStatus,
    fee_payment_status: payment.feePaymentStatus,
    settlement_status: payment.settlementStatus,
    fee_details: {
      fee_sats: payment.feeAmountSats.toString(),
      merchant_sats: payment.merchantAmountSats.toString(),
      total_sats: payment.totalAmountSats.toString(),
      fee_bps: payment.feeBps,
      fee_mode: payment.feeMode,
      quote_id: payment.quoteId,
      quote_expires_at: payment.quoteExpiresAt?.toISOString() ?? null,
      plan_kind: payment.planKind,
      fee_below_dust: payment.feeBelowDust,
      dust_threshold_sats: payment.dustThresholdSats?.toString() ?? null,
    },
    payment_methods: {
      onchain: {
        mode: payment.planKind === 'DUAL_OUTPUT' ? 'DUAL_OUTPUT' : 'SINGLE_MERCHANT_URI',
        merchant_address: payment.merchantAddress,
        fee_address: payment.feeAddress,
        merchant_sats: payment.merchantAmountSats.toString(),
        fee_sats: payment.planKind === 'DUAL_OUTPUT' ? payment.feeAmountSats.toString() : '0',
        uri: payment.onchainUri,
        fee_obligation_id: payment.feeObligationId,
        txid: bitcoin?.txid ?? null,
        merchant_vout: bitcoin?.merchantVout ?? null,
        fee_vout: bitcoin?.feeVout ?? null,
        confirmations: bitcoin?.confirmations ?? 0,
        required_confirmations: bitcoin?.requiredConfirmations ?? 0,
      },
      lightning: (() => {
        const dual = isCustomerDualInvoiceStrategy(payment.lightningFeeStrategy);
        const mode = dual ? 'CUSTOMER_DUAL_INVOICE' : 'MERCHANT_PAID_PERIODIC';
        return {
          mode,
          independent_invoices: (dual ? 2 : 1) as 1 | 2,
          customer_wallet_payments: (dual ? 2 : 1) as 1 | 2,
          fake_single_payment_split: false as const,
          merchant_invoice: payment.lightningMerchantInvoice,
          merchant_payment_hash: payment.lightningMerchantPaymentHash,
          merchant_node_pubkey: payment.lightningMerchantNodePubkey,
          fee_invoice: payment.lightningFeeInvoice,
          fee_payment_hash: payment.lightningFeePaymentHash,
          fee_node_pubkey: payment.lightningFeeNodePubkey,
          fee_obligation_id: dual ? null : payment.feeObligationId,
        };
      })(),
    },
    checkout_url: payment.checkoutUrl,
    expires_at: payment.expiresAt?.toISOString() ?? null,
    created_at: payment.createdAt.toISOString(),
    updated_at: payment.updatedAt.toISOString(),
  };
}
