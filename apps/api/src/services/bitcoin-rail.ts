import {
  buildBip21Uri,
  buildMultiOutputPlan,
  deriveWatchOnlyAddress,
  exportPayToMany,
  normalizeWatchOnlyDescriptor,
  verifyAndBroadcastCustomerPsbt,
  type BitcoinRpcClient,
  type MultiOutputPlan,
  type PayToManyExport,
  type PsbtVerifyResult,
} from '@satoshiflow/blockchain';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { OutputScriptType } from '@satoshiflow/money';
import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import type { AppStore, BitcoinAttemptRecord, PaymentIntentRecord } from '../store/types.js';

export interface BitcoinRailConfig {
  rpc: BitcoinRpcClient | null;
  feeDescriptor: string | null;
  requiredConfirmations: number;
  minOnchainFeeSats: bigint;
  watchQueue?: {
    add: (name: string, data: OnchainWatchJobPayload, opts?: object) => Promise<unknown>;
  } | null;
}

export interface OnchainWatchJobPayload {
  paymentId: string;
  merchantId: string;
  txid: string;
  requiredConfirmations: number;
}

/**
 * Provisions Bitcoin on-chain payment instructions from watch-only descriptors.
 * Never stores private keys; never silently redirects merchant funds.
 */
export class BitcoinRailService {
  private platformFeeIndex = 0;

  constructor(
    private readonly store: AppStore,
    private readonly config: BitcoinRailConfig,
  ) {}

  async provisionOnchainInstructions(input: {
    payment: PaymentIntentRecord;
    walletSupportsMultiOutput: boolean;
  }): Promise<{
    payment: PaymentIntentRecord;
    attempt: BitcoinAttemptRecord | null;
    plan: MultiOutputPlan | null;
  }> {
    const wallet = await this.store.getWalletConfig(input.payment.merchantId);
    if (!wallet?.onchainDescriptor) {
      return { payment: input.payment, attempt: null, plan: null };
    }

    normalizeWatchOnlyDescriptor(wallet.onchainDescriptor, {
      ...(wallet.preferredScriptType
        ? { preferredScriptType: wallet.preferredScriptType }
        : {}),
    });

    const scriptType: OutputScriptType = wallet.preferredScriptType ?? 'P2WPKH';
    const derivationIndex = await this.store.allocateDerivationIndex(input.payment.merchantId);

    let merchantAddress: string;
    if (this.config.rpc) {
      const derived = await deriveWatchOnlyAddress({
        rpc: this.config.rpc,
        descriptor: wallet.onchainDescriptor,
        allocateIndex: () => derivationIndex,
        preferredScriptType: scriptType,
      });
      merchantAddress = derived.address;
    } else {
      // Lab/unit path without bitcoind: deterministic placeholder from descriptor+index
      merchantAddress = `bcrt1q${hashTag(wallet.onchainDescriptor + String(derivationIndex)).slice(0, 38)}`;
    }

    let feeAddress: string | null = null;
    let feeDerivationIndex: number | null = null;

    // Probe whether dust/wallet policy allows a dual-output fee leg.
    const probe = buildMultiOutputPlan({
      merchantAddress,
      feeAddress: null,
      merchantAmountSats: input.payment.merchantAmountSats,
      feeAmountSats: input.payment.feeAmountSats,
      feeScriptType: scriptType,
      minOnchainFeeSats: this.config.minOnchainFeeSats,
      walletSupportsMultiOutput: input.walletSupportsMultiOutput,
      feeMode: input.payment.feeMode,
      feeBps: input.payment.feeBps,
    });

    const wantsDualOutput =
      input.walletSupportsMultiOutput &&
      input.payment.feeMode === 'CUSTOMER_PAYS' &&
      !probe.feeBelowDust &&
      this.config.feeDescriptor !== null &&
      input.payment.feeAmountSats > 0n;

    if (wantsDualOutput && this.config.feeDescriptor) {
      feeDerivationIndex = this.platformFeeIndex;
      this.platformFeeIndex += 1;
      if (this.config.rpc) {
        const feeDerived = await deriveWatchOnlyAddress({
          rpc: this.config.rpc,
          descriptor: this.config.feeDescriptor,
          allocateIndex: () => feeDerivationIndex!,
        });
        feeAddress = feeDerived.address;
      } else {
        feeAddress = `bcrt1qfee${hashTag(this.config.feeDescriptor + String(feeDerivationIndex)).slice(0, 35)}`;
      }
    }

    const plan = buildMultiOutputPlan({
      merchantAddress,
      feeAddress,
      merchantAmountSats: input.payment.merchantAmountSats,
      feeAmountSats: input.payment.feeAmountSats,
      feeScriptType: scriptType,
      minOnchainFeeSats: this.config.minOnchainFeeSats,
      walletSupportsMultiOutput: input.walletSupportsMultiOutput,
      feeMode: input.payment.feeMode,
      feeBps: input.payment.feeBps,
    });

    const onchainUri = buildBip21Uri({
      address: merchantAddress,
      amountSats: plan.merchantAmountSats,
      label: 'SatoshiFlow merchant payment',
    });

    const attempt = await this.store.createBitcoinAttempt({
      id: `bta_${input.payment.id}`,
      paymentIntentId: input.payment.id,
      merchantAddress,
      merchantDerivationIndex: derivationIndex,
      merchantScriptType: scriptType,
      feeAddress: plan.feeAddress,
      feeScriptType: plan.feeAddress ? scriptType : null,
      feeDerivationIndex,
      usesMultiOutput: plan.kind === 'DUAL_OUTPUT',
      feeBelowDust: plan.feeBelowDust,
      dustThresholdSats: plan.dustThresholdSats,
      expectedMerchantSats: plan.merchantAmountSats,
      expectedFeeSats: plan.kind === 'DUAL_OUTPUT' ? plan.feeAmountSats : 0n,
      txid: null,
      merchantVout: null,
      feeVout: null,
      merchantReceivedSats: null,
      feeReceivedSats: null,
      confirmations: 0,
      requiredConfirmations: Math.max(
        input.payment.requiredConfirmations,
        this.config.requiredConfirmations,
      ),
      rbfFlag: false,
      blockHash: null,
      status: 'INSTR_ISSUED',
      psbtPlanJson: {
        kind: plan.kind,
        bip21SplitsOutputs: false,
        usesBip70: false,
        payToMany: exportPayToMany(plan),
      },
    });

    let feeObligationId = input.payment.feeObligationId;
    let feePaymentStatus = input.payment.feePaymentStatus;
    if (
      plan.kind === 'MERCHANT_PAID_PERIODIC' &&
      input.payment.feeAmountSats > 0n &&
      !feeObligationId
    ) {
      const obligation = await this.store.createFeeObligation({
        id: createPrefixedId('fob'),
        merchantId: input.payment.merchantId,
        paymentIntentId: input.payment.id,
        amountSats: input.payment.feeAmountSats,
        feeMsats: input.payment.feeMsats,
        status: 'OPEN',
        reason: plan.feeBelowDust ? 'ONCHAIN_FEE_SUB_DUST' : 'ONCHAIN_WALLET_NO_MULTI_OUTPUT',
        dueAt: null,
        paidAt: null,
        apiKeyId: input.payment.apiKeyId,
        apiKeyLabel: input.payment.apiKeyLabel,
        apiKeyBusinessName: input.payment.apiKeyBusinessName,
      });
      feeObligationId = obligation.id;
      feePaymentStatus = 'FEE_OBLIGATION_RECORDED';
      metrics.recordFeeObligation('accrued');
    } else if (plan.kind === 'MERCHANT_PAID_PERIODIC' && input.payment.feeAmountSats > 0n) {
      feePaymentStatus = 'FEE_OBLIGATION_RECORDED';
    }

    const payment = await this.store.patchPayment(input.payment.merchantId, input.payment.id, {
      planKind: plan.kind,
      feeBelowDust: plan.feeBelowDust,
      dustThresholdSats: plan.dustThresholdSats,
      merchantAddress,
      feeAddress: plan.feeAddress,
      onchainUri,
      totalAmountSats: plan.totalAmountSats,
      feeObligationId,
      feePaymentStatus,
    });

    return { payment: payment ?? input.payment, attempt, plan };
  }

  async getPayToMany(merchantId: string, paymentId: string): Promise<{
    payment_id: string;
    plan: MultiOutputPlan;
    export: PayToManyExport;
  }> {
    const payment = await this.store.getPayment(merchantId, paymentId);
    if (!payment) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    if (!payment.merchantAddress) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: 'Payment has no on-chain merchant address',
      });
    }

    const plan = buildMultiOutputPlan({
      merchantAddress: payment.merchantAddress,
      feeAddress: payment.feeAddress,
      merchantAmountSats: payment.merchantAmountSats,
      feeAmountSats: payment.feeAmountSats,
      feeScriptType: 'P2WPKH',
      minOnchainFeeSats: this.config.minOnchainFeeSats,
      walletSupportsMultiOutput: payment.planKind === 'DUAL_OUTPUT',
      feeMode: payment.feeMode,
      feeBps: payment.feeBps,
    });

    return {
      payment_id: payment.id,
      plan,
      export: exportPayToMany(plan),
    };
  }

  /**
   * Public hosted-checkout path: verify by payment id alone (token == payment id).
   * Customers paste a signed PSBT; no API key is required.
   */
  async verifyAndBroadcastPsbtByPaymentId(
    paymentId: string,
    psbtBase64: string,
    rawTxHex?: string,
  ): Promise<PsbtVerifyResult & { txid?: string; payment_id: string }> {
    const payment = await this.store.getPaymentById(paymentId);
    if (!payment) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }
    return this.verifyAndBroadcastPsbt(payment.merchantId, paymentId, psbtBase64, rawTxHex);
  }

  async verifyAndBroadcastPsbt(
    merchantId: string,
    paymentId: string,
    psbtBase64: string,
    rawTxHex?: string,
  ): Promise<PsbtVerifyResult & { txid?: string; payment_id: string }> {
    if (!this.config.rpc) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: 'Bitcoin RPC is not configured',
      });
    }

    const payment = await this.store.getPayment(merchantId, paymentId);
    if (!payment?.merchantAddress) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Payment not found' });
    }

    const plan = buildMultiOutputPlan({
      merchantAddress: payment.merchantAddress,
      feeAddress: payment.feeAddress,
      merchantAmountSats: payment.merchantAmountSats,
      feeAmountSats: payment.feeAmountSats,
      minOnchainFeeSats: this.config.minOnchainFeeSats,
      walletSupportsMultiOutput: payment.planKind === 'DUAL_OUTPUT',
      feeMode: payment.feeMode,
      feeBps: payment.feeBps,
    });

    const result = await verifyAndBroadcastCustomerPsbt({
      rpc: this.config.rpc,
      psbtBase64,
      plan,
      ...(rawTxHex !== undefined ? { rawTxHex } : {}),
    });

    if (result.ok && result.txid) {
      await this.store.updateBitcoinAttempt(paymentId, {
        txid: result.txid,
        merchantVout: result.merchantVout,
        feeVout: result.feeVout,
        merchantReceivedSats: result.merchantSats,
        feeReceivedSats: result.feeSats,
        status: 'MEMPOOL_SEEN',
        rbfFlag: true,
      });
      await this.store.patchPayment(merchantId, paymentId, {
        status: 'PAYMENT_DETECTED',
        settlementStatus: 'PAYMENT_DETECTED',
        merchantPaymentStatus: 'DETECTED',
        feePaymentStatus:
          plan.kind === 'DUAL_OUTPUT' ? 'DETECTED' : payment.feePaymentStatus,
      });

      if (this.config.watchQueue) {
        const attempt = await this.store.getBitcoinAttempt(paymentId);
        const requiredConfirmations = Math.max(
          payment.requiredConfirmations,
          attempt?.requiredConfirmations ?? this.config.requiredConfirmations,
          this.config.requiredConfirmations,
        );
        await this.config.watchQueue.add(
          'check-confirmations',
          {
            paymentId,
            merchantId,
            txid: result.txid,
            requiredConfirmations,
          },
          {
            jobId: `onchain:${result.txid}`,
            repeat: { every: 5_000 },
            removeOnComplete: true,
            removeOnFail: 100,
          },
        );
      }
    }

    return { ...result, payment_id: paymentId };
  }
}

function hashTag(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0') + Buffer.from(value).toString('hex');
}
