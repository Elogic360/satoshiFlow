import {
  canTransitionPayment,
  normalizePaymentRail,
  SatoshiFlowError,
  type PaymentRail,
  type PaymentStatus,
} from '@satoshiflow/contracts';
import { transitionPayment } from '@satoshiflow/database';
import { metrics, type PaymentRailLabel } from '@satoshiflow/observability';
import type { CreatePaymentRequest, PaymentResponse } from '@satoshiflow/validation';
import type {
  ApiKeyAttributionFields,
  AppStore,
  BitcoinAttemptRecord,
  LightningAttemptRecord,
  PaymentIntentRecord,
} from '../store/types.js';
import { UNATTRIBUTED_API_KEY } from '../lib/api-key-attribution.js';
import { toPaymentResponse, type PaymentService } from './payments.js';
import {
  mapStatusToCheckoutEvent,
  type CheckoutEventBus,
  type CheckoutStreamEvent,
} from './event-bus.js';
import type { OutboxWriter } from './outbox-writer.js';

export type OrchestrationRail = 'ONCHAIN' | 'LIGHTNING' | 'BOTH';

const OPEN_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'UNDERPAID',
  'REPLACED',
]);

export interface RailSettlementNotice {
  paymentId: string;
  merchantId: string;
  winningRail: 'ONCHAIN' | 'LIGHTNING';
  toStatus: PaymentStatus;
  evidenceId: string;
  merchantPaymentStatus?: string;
  feePaymentStatus?: string;
  details?: Record<string, unknown>;
}

/**
 * Unified Payment Orchestration Router.
 *
 * Coordinates single-rail (ONCHAIN/BITCOIN, LIGHTNING) and dual-rail (AUTO/BOTH)
 * intents. On dual-rail race, the unused rail is marked SUPERSEDED without
 * mutating any ledger entries.
 */
export class PaymentRouter {
  private readonly seenEventIds = new Set<string>();

  constructor(
    private readonly store: AppStore,
    private readonly payments: PaymentService,
    private readonly eventBus: CheckoutEventBus | null = null,
    private readonly outbox: OutboxWriter | null = null,
  ) {}

  /** Normalize BITCOIN/BOTH aliases into frozen contract rails. */
  resolveRailPreference(input: string | CreatePaymentRequest['railPreference']): PaymentRail {
    const normalized = normalizePaymentRail(String(input));
    if (!normalized) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: `Unknown rail preference: ${input}`,
      });
    }
    return normalized;
  }

  orchestrationRails(rail: PaymentRail): OrchestrationRail {
    if (rail === 'ONCHAIN') return 'ONCHAIN';
    if (rail === 'LIGHTNING') return 'LIGHTNING';
    return 'BOTH';
  }

  async createPayment(
    merchantId: string,
    input: CreatePaymentRequest,
    idempotencyKey: string,
    attribution: ApiKeyAttributionFields = UNATTRIBUTED_API_KEY,
  ): Promise<PaymentResponse> {
    const rail = this.resolveRailPreference(input.railPreference);
    const payment = await this.payments.create(
      merchantId,
      { ...input, railPreference: rail },
      idempotencyKey,
      attribution,
    );
    metrics.recordPaymentIntent('created', railToMetricLabel(rail));
    return payment;
  }

  /**
   * Dual-rail race handler: when one rail settles, supersede the unused rail
   * and publish checkout + outbox events. Never reverses or mutates ledger.
   */
  async onRailSettled(notice: RailSettlementNotice): Promise<{
    payment: PaymentIntentRecord;
    supersededRail: 'ONCHAIN' | 'LIGHTNING' | null;
  }> {
    const payment = await this.store.getPaymentById(notice.paymentId);
    if (!payment || payment.merchantId !== notice.merchantId) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    const alreadyConfirmed = payment.status === 'PAID' || payment.status === 'ACCOUNTED';

    const rails = this.orchestrationRails(payment.rail);
    let supersededRail: 'ONCHAIN' | 'LIGHTNING' | null = null;

    if (rails === 'BOTH') {
      if (notice.winningRail === 'ONCHAIN') {
        supersededRail = await this.supersedeLightningRail(payment);
      } else {
        supersededRail = await this.supersedeOnchainRail(payment);
      }
    }

    const meta = {
      ...(payment.metadata ?? {}),
      selectedRail: notice.winningRail,
      ...(supersededRail ? { supersededRail } : {}),
    };

    const patched =
      (await this.store.patchPayment(payment.merchantId, payment.id, {
        status: notice.toStatus,
        settlementStatus: notice.toStatus,
        ...(notice.merchantPaymentStatus
          ? { merchantPaymentStatus: notice.merchantPaymentStatus }
          : {}),
        ...(notice.feePaymentStatus ? { feePaymentStatus: notice.feePaymentStatus } : {}),
        metadata: meta,
      })) ?? payment;

    await this.emitCheckoutEvent(patched, notice.toStatus, notice.evidenceId, notice.details);
    await this.enqueueOutboxTransition(patched, payment.status, notice);

    if (
      !alreadyConfirmed &&
      (notice.toStatus === 'PAID' || notice.toStatus === 'ACCOUNTED')
    ) {
      metrics.recordPaymentIntent('confirmed', notice.winningRail);
    }

    return { payment: patched, supersededRail };
  }

  /**
   * Expire unpaid intents whose expiresAt has passed.
   * Job name: expire-payment / queue sf.payments.expire
   */
  async expireUnpaidPayments(now: Date = new Date()): Promise<{
    expired: string[];
    skipped: string[];
  }> {
    const candidates = await this.store.listExpirablePayments(now);
    const expired: string[] = [];
    const skipped: string[] = [];

    for (const payment of candidates) {
      if (!OPEN_STATUSES.has(payment.status)) {
        skipped.push(payment.id);
        continue;
      }
      if (payment.expiresAt && payment.expiresAt.getTime() > now.getTime()) {
        skipped.push(payment.id);
        continue;
      }

      const transition = transitionPayment(
        {
          paymentId: payment.id,
          from: payment.status,
          to: 'EXPIRED',
          evidence: {
            eventId: `expire:${payment.id}:${payment.expiresAt?.toISOString() ?? 'none'}`,
            kind: 'expired',
          },
        },
        this.seenEventIds,
      );

      if (transition.outcome === 'rejected') {
        skipped.push(payment.id);
        continue;
      }
      if (transition.outcome === 'duplicate') {
        skipped.push(payment.id);
        continue;
      }

      const updated = await this.store.patchPayment(payment.merchantId, payment.id, {
        status: 'EXPIRED',
        settlementStatus: 'EXPIRED',
      });
      if (!updated) {
        skipped.push(payment.id);
        continue;
      }

      // Mark open attempts superseded/expired without touching ledger.
      await this.markAttemptsExpired(updated);
      await this.emitCheckoutEvent(updated, 'EXPIRED', transition.audit?.details?.['eventId'] as string ?? `expire:${payment.id}`);
      if (this.outbox) {
        await this.outbox.enqueueWebhookEvent({
          merchantId: updated.merchantId,
          paymentId: updated.id,
          eventType: 'payment.expired',
          evidenceId: `expire:${updated.id}`,
          payload: {
            id: `evt_expire_${updated.id}`,
            type: 'payment.expired',
            created_at: new Date().toISOString(),
            data: {
              payment_id: updated.id,
              status: 'EXPIRED',
            },
          },
        });
      }
      expired.push(updated.id);
      metrics.recordPaymentIntent('expired', railToMetricLabel(updated.rail));
    }

    return { expired, skipped };
  }

  async getPublicCheckout(token: string): Promise<PublicCheckoutView> {
    const payment = await this.store.getPaymentById(token);
    if (!payment) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Checkout not found' });
    }
    return toPublicCheckoutView(payment, await this.loadAttempts(payment.id));
  }

  private async supersedeLightningRail(
    payment: PaymentIntentRecord,
  ): Promise<'LIGHTNING'> {
    const attempt = await this.store.getLightningAttempt(payment.id);
    if (attempt && attempt.status !== 'SUPERSEDED' && attempt.status !== 'BOTH_SETTLED') {
      await this.store.updateLightningAttempt(payment.id, { status: 'SUPERSEDED' });
    }
    return 'LIGHTNING';
  }

  private async supersedeOnchainRail(
    payment: PaymentIntentRecord,
  ): Promise<'ONCHAIN'> {
    const attempt = await this.store.getBitcoinAttempt(payment.id);
    if (
      attempt &&
      attempt.status !== 'SUPERSEDED' &&
      attempt.status !== 'CONFIRMED_N'
    ) {
      await this.store.updateBitcoinAttempt(payment.id, { status: 'SUPERSEDED' });
    }
    return 'ONCHAIN';
  }

  private async markAttemptsExpired(payment: PaymentIntentRecord): Promise<void> {
    const btc = await this.store.getBitcoinAttempt(payment.id);
    if (btc && btc.status !== 'CONFIRMED_N' && btc.status !== 'SUPERSEDED') {
      await this.store.updateBitcoinAttempt(payment.id, { status: 'EXPIRED' });
    }
    const ln = await this.store.getLightningAttempt(payment.id);
    if (
      ln &&
      ln.status !== 'BOTH_SETTLED' &&
      ln.status !== 'MERCHANT_SETTLED_OBLIGATION' &&
      ln.status !== 'SUPERSEDED'
    ) {
      await this.store.updateLightningAttempt(payment.id, { status: 'EXPIRED' });
    }
  }

  private async emitCheckoutEvent(
    payment: PaymentIntentRecord,
    status: string,
    evidenceId?: string,
    details?: Record<string, unknown>,
  ): Promise<void> {
    if (!this.eventBus) return;
    const eventName = mapStatusToCheckoutEvent(status);
    if (!eventName) return;
    const payload: CheckoutStreamEvent = {
      event: eventName,
      paymentId: payment.id,
      status: payment.status,
      merchantPaymentStatus: payment.merchantPaymentStatus,
      feePaymentStatus: payment.feePaymentStatus,
      selectedRail:
        typeof payment.metadata?.['selectedRail'] === 'string'
          ? payment.metadata['selectedRail']
          : null,
      at: new Date().toISOString(),
      ...(evidenceId !== undefined ? { evidenceId } : {}),
      ...(details !== undefined ? { details } : {}),
    };
    await this.eventBus.publish(payment.id, payload);
  }

  private async enqueueOutboxTransition(
    payment: PaymentIntentRecord,
    fromStatus: PaymentStatus,
    notice: RailSettlementNotice,
  ): Promise<void> {
    if (!this.outbox) return;
    const eventType =
      notice.toStatus === 'PAID' || notice.toStatus === 'ACCOUNTED'
        ? 'payment.paid'
        : notice.toStatus === 'PAYMENT_DETECTED'
          ? 'payment.payment_detected'
          : notice.toStatus === 'PARTIALLY_PAID'
            ? 'payment.partially_paid'
            : notice.toStatus === 'UNDERPAID'
              ? 'payment.underpaid'
              : notice.toStatus === 'EXPIRED'
                ? 'payment.expired'
                : null;
    if (!eventType) return;
    await this.outbox.enqueueWebhookEvent({
      merchantId: payment.merchantId,
      paymentId: payment.id,
      eventType,
      evidenceId: notice.evidenceId,
      payload: {
        id: `evt_${notice.evidenceId}`,
        type: eventType,
        created_at: new Date().toISOString(),
        data: {
          payment_id: payment.id,
          status: notice.toStatus,
          from_status: fromStatus,
          selected_rail: notice.winningRail,
          merchant_settlement: notice.details?.['merchantSettlement'] ?? {},
          fee_settlement: notice.details?.['feeSettlement'] ?? {},
        },
      },
    });
  }

  private async loadAttempts(paymentId: string): Promise<{
    bitcoin: BitcoinAttemptRecord | null;
    lightning: LightningAttemptRecord | null;
  }> {
    return {
      bitcoin: await this.store.getBitcoinAttempt(paymentId),
      lightning: await this.store.getLightningAttempt(paymentId),
    };
  }
}

export interface PublicCheckoutView {
  id: string;
  status: PaymentStatus;
  rail: PaymentRail;
  orchestration: OrchestrationRail;
  fee_mode: PaymentIntentRecord['feeMode'];
  lightning_fee_strategy: PaymentIntentRecord['lightningFeeStrategy'];
  plan_kind: PaymentIntentRecord['planKind'];
  fee_bps: number;
  settlement_status: PaymentStatus;
  expires_at: string | null;
  return_url: string | null;
  amounts: {
    merchant_sats: string;
    fee_sats: string;
    total_sats: string;
    fiat_amount_minor: string | null;
    fiat_currency: string | null;
    exchange_rate_minor_per_btc: string | null;
  };
  merchant_payment_status: string;
  fee_payment_status: string;
  selected_rail: string | null;
  bitcoin: {
    status: string | null;
    merchant_address: string | null;
    fee_address: string | null;
    uri: string | null;
    uses_multi_output: boolean;
    expected_merchant_sats: string | null;
    expected_fee_sats: string | null;
    pay_to_many: Record<string, unknown> | null;
    confirmations: number;
    required_confirmations: number;
    rbf: boolean;
    txid: string | null;
    merchant_vout: number | null;
    fee_vout: number | null;
    fee_below_dust: boolean;
    dust_threshold_sats: string | null;
    plan_kind: PaymentIntentRecord['planKind'];
    superseded: boolean;
  } | null;
  lightning: {
    status: string | null;
    mode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE' | null;
    merchant_invoice: string | null;
    fee_invoice: string | null;
    merchant_payment_hash: string | null;
    fee_payment_hash: string | null;
    merchant_amount_sats: string | null;
    fee_amount_sats: string | null;
    merchant_node_pubkey: string | null;
    fee_node_pubkey: string | null;
    independent_invoices: 1 | 2;
    fake_single_payment_split: false;
    superseded: boolean;
  } | null;
  fee_obligation_id: string | null;
  proofs: {
    bitcoin_txid: string | null;
    bitcoin_merchant_outpoint: string | null;
    bitcoin_fee_outpoint: string | null;
    lightning_merchant_r_hash: string | null;
    lightning_fee_r_hash: string | null;
  };
}

export function toPublicCheckoutView(
  payment: PaymentIntentRecord,
  attempts: {
    bitcoin: BitcoinAttemptRecord | null;
    lightning: LightningAttemptRecord | null;
  },
): PublicCheckoutView {
  const rail = payment.rail;
  const orchestration: OrchestrationRail =
    rail === 'ONCHAIN' ? 'ONCHAIN' : rail === 'LIGHTNING' ? 'LIGHTNING' : 'BOTH';
  const selected =
    typeof payment.metadata?.['selectedRail'] === 'string'
      ? payment.metadata['selectedRail']
      : null;

  const includeBitcoin = rail === 'ONCHAIN' || rail === 'AUTO';
  const includeLightning = rail === 'LIGHTNING' || rail === 'AUTO';

  const returnUrl =
    typeof payment.metadata?.['returnUrl'] === 'string'
      ? payment.metadata['returnUrl']
      : typeof payment.metadata?.['return_url'] === 'string'
        ? payment.metadata['return_url']
        : null;

  const lnMode =
    attempts.lightning?.feeMode ??
    (payment.lightningFeeStrategy === 'TWO_STEP_CUSTOMER' ||
    payment.lightningFeeStrategy === 'CUSTOMER_DUAL_INVOICE'
      ? 'CUSTOMER_DUAL_INVOICE'
      : 'MERCHANT_PAID_PERIODIC');

  const txid = attempts.bitcoin?.txid ?? null;
  const merchantVout = attempts.bitcoin?.merchantVout ?? null;
  const feeVout = attempts.bitcoin?.feeVout ?? null;

  return {
    id: payment.id,
    status: payment.status,
    rail,
    orchestration,
    fee_mode: payment.feeMode,
    lightning_fee_strategy: payment.lightningFeeStrategy,
    plan_kind: payment.planKind,
    fee_bps: payment.feeBps,
    settlement_status: payment.settlementStatus,
    expires_at: payment.expiresAt?.toISOString() ?? null,
    return_url: returnUrl,
    amounts: {
      merchant_sats: payment.merchantAmountSats.toString(),
      fee_sats: payment.feeAmountSats.toString(),
      total_sats: payment.totalAmountSats.toString(),
      fiat_amount_minor: payment.fiatAmountMinor?.toString() ?? null,
      fiat_currency: payment.fiatCurrency,
      exchange_rate_minor_per_btc: payment.exchangeRateMinorPerBtc?.toString() ?? null,
    },
    merchant_payment_status: payment.merchantPaymentStatus,
    fee_payment_status: payment.feePaymentStatus,
    selected_rail: selected,
    bitcoin: includeBitcoin
      ? {
          status: attempts.bitcoin?.status ?? null,
          merchant_address: payment.merchantAddress,
          fee_address: payment.feeAddress,
          uri: payment.onchainUri,
          uses_multi_output: attempts.bitcoin?.usesMultiOutput ?? payment.planKind === 'DUAL_OUTPUT',
          expected_merchant_sats: attempts.bitcoin?.expectedMerchantSats.toString() ?? null,
          expected_fee_sats: attempts.bitcoin?.expectedFeeSats.toString() ?? null,
          pay_to_many:
            attempts.bitcoin?.psbtPlanJson &&
            typeof attempts.bitcoin.psbtPlanJson === 'object'
              ? (attempts.bitcoin.psbtPlanJson as Record<string, unknown>)
              : null,
          confirmations: attempts.bitcoin?.confirmations ?? 0,
          required_confirmations: attempts.bitcoin?.requiredConfirmations ?? 1,
          rbf: attempts.bitcoin?.rbfFlag ?? false,
          txid,
          merchant_vout: merchantVout,
          fee_vout: feeVout,
          fee_below_dust: attempts.bitcoin?.feeBelowDust ?? payment.feeBelowDust,
          dust_threshold_sats:
            attempts.bitcoin?.dustThresholdSats?.toString() ??
            payment.dustThresholdSats?.toString() ??
            null,
          plan_kind: payment.planKind,
          superseded: attempts.bitcoin?.status === 'SUPERSEDED',
        }
      : null,
    lightning: includeLightning
      ? {
          status: attempts.lightning?.status ?? null,
          mode: lnMode,
          merchant_invoice: payment.lightningMerchantInvoice,
          fee_invoice: payment.lightningFeeInvoice,
          merchant_payment_hash: payment.lightningMerchantPaymentHash,
          fee_payment_hash: payment.lightningFeePaymentHash,
          merchant_amount_sats:
            attempts.lightning?.merchantAmountSats.toString() ??
            payment.merchantAmountSats.toString(),
          fee_amount_sats:
            attempts.lightning?.feeAmountSats.toString() ?? payment.feeAmountSats.toString(),
          merchant_node_pubkey: payment.lightningMerchantNodePubkey,
          fee_node_pubkey: payment.lightningFeeNodePubkey,
          independent_invoices: lnMode === 'CUSTOMER_DUAL_INVOICE' ? 2 : 1,
          fake_single_payment_split: false,
          superseded: attempts.lightning?.status === 'SUPERSEDED',
        }
      : null,
    fee_obligation_id: payment.feeObligationId,
    proofs: {
      bitcoin_txid: txid,
      bitcoin_merchant_outpoint:
        txid !== null && merchantVout !== null ? `${txid}:${merchantVout}` : null,
      bitcoin_fee_outpoint: txid !== null && feeVout !== null ? `${txid}:${feeVout}` : null,
      lightning_merchant_r_hash: payment.lightningMerchantPaymentHash,
      lightning_fee_r_hash: payment.lightningFeePaymentHash,
    },
  };
}

function railToMetricLabel(rail: PaymentRail): PaymentRailLabel {
  if (rail === 'ONCHAIN') return 'ONCHAIN';
  if (rail === 'LIGHTNING') return 'LIGHTNING';
  return 'AUTO';
}

/** Re-export helper used by payments service responses. */
export { toPaymentResponse, canTransitionPayment };
