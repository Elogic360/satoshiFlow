import { Prisma } from '@prisma/client';
import type {
  BitcoinPaymentAttempt,
  FeeObligation,
  LightningPaymentAttempt,
  PaymentIntent,
} from '@prisma/client';
import type {
  FeeMode,
  LightningFeeStrategy,
  PaymentRail,
  PaymentStatus,
} from '@satoshiflow/contracts';
import type { ApiKeyScope, MerchantUserRole } from '@satoshiflow/validation';
import type {
  ApiKeyRecord,
  BitcoinAttemptRecord,
  FeeObligationRecord,
  LightningAttemptRecord,
  MerchantRecord,
  MerchantUserRecord,
  PaymentIntentRecord,
  WalletConfigRecord,
} from './types.js';

export type PaymentIntentWithAttempts = PaymentIntent & {
  bitcoinAttempts?: BitcoinPaymentAttempt[];
  lightningAttempts?: LightningPaymentAttempt[];
};

export function asJsonObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function toInputJson(
  value: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return Prisma.JsonNull;
  }
  return value as Prisma.InputJsonValue;
}

export function mapMerchant(row: {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}): MerchantRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapUser(row: {
  id: string;
  merchantId: string;
  email: string;
  passwordHash: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}): MerchantUserRecord {
  return {
    id: row.id,
    merchantId: row.merchantId,
    email: row.email,
    passwordHash: row.passwordHash,
    role: row.role as MerchantUserRole,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapApiKey(row: {
  id: string;
  merchantId: string;
  keyHash: string;
  prefix: string;
  label: string | null;
  businessName: string | null;
  scopes: string[];
  isLive: boolean;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}): ApiKeyRecord {
  return {
    id: row.id,
    merchantId: row.merchantId,
    keyHash: row.keyHash,
    prefix: row.prefix,
    label: row.label,
    businessName: row.businessName,
    scopes: row.scopes as ApiKeyScope[],
    isLive: row.isLive,
    revokedAt: row.revokedAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

export function mapWallet(row: {
  id: string;
  merchantId: string;
  onchainDescriptor: string | null;
  onchainNetwork: string | null;
  preferredScriptType: WalletConfigRecord['preferredScriptType'];
  derivationIndex: number;
  lightningNodePubkey: string | null;
  lightningEndpoint: string | null;
  lightningTlsCertFingerprint: string | null;
  lightningSecretRef: string | null;
  lightningImplementation: string | null;
  createdAt: Date;
  updatedAt: Date;
}): WalletConfigRecord {
  return {
    id: row.id,
    merchantId: row.merchantId,
    onchainDescriptor: row.onchainDescriptor,
    onchainNetwork: row.onchainNetwork,
    preferredScriptType: row.preferredScriptType,
    derivationIndex: row.derivationIndex,
    lightningNodePubkey: row.lightningNodePubkey,
    lightningEndpoint: row.lightningEndpoint,
    lightningTlsCertFingerprint: row.lightningTlsCertFingerprint,
    lightningSecretRef: row.lightningSecretRef,
    lightningImplementation: row.lightningImplementation,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapBitcoinAttempt(row: BitcoinPaymentAttempt): BitcoinAttemptRecord {
  return {
    id: row.id,
    paymentIntentId: row.paymentIntentId,
    merchantAddress: row.merchantAddress,
    merchantDerivationIndex: row.merchantDerivationIndex,
    merchantScriptType: row.merchantScriptType,
    feeAddress: row.feeAddress,
    feeScriptType: row.feeScriptType,
    feeDerivationIndex: row.feeDerivationIndex,
    usesMultiOutput: row.usesMultiOutput,
    feeBelowDust: row.feeBelowDust,
    dustThresholdSats: row.dustThresholdSats,
    expectedMerchantSats: row.expectedMerchantSats,
    expectedFeeSats: row.expectedFeeSats,
    txid: row.txid,
    merchantVout: row.merchantVout,
    feeVout: row.feeVout,
    merchantReceivedSats: row.merchantReceivedSats,
    feeReceivedSats: row.feeReceivedSats,
    confirmations: row.confirmations,
    requiredConfirmations: row.requiredConfirmations,
    rbfFlag: row.rbfFlag,
    blockHash: row.blockHash,
    status: row.status,
    psbtPlanJson: asJsonObject(row.psbtPlanJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapLightningAttempt(row: LightningPaymentAttempt): LightningAttemptRecord {
  const feeMode =
    row.feeMode === 'CUSTOMER_DUAL_INVOICE' ? 'CUSTOMER_DUAL_INVOICE' : 'MERCHANT_PAID_PERIODIC';
  return {
    id: row.id,
    paymentIntentId: row.paymentIntentId,
    paymentRequest: row.paymentRequest,
    paymentHash: row.paymentHash,
    merchantAmountSats: row.merchantAmountSats,
    merchantSettledAt: row.merchantSettledAt,
    feePaymentRequest: row.feePaymentRequest,
    feePaymentHash: row.feePaymentHash,
    feeAmountSats: row.feeAmountSats,
    feeSettledAt: row.feeSettledAt,
    merchantNodePubkey: row.merchantNodePubkey,
    feeNodePubkey: row.feeNodePubkey,
    feeMode,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapFeeObligation(row: FeeObligation): FeeObligationRecord {
  return {
    id: row.id,
    merchantId: row.merchantId,
    paymentIntentId: row.paymentIntentId,
    amountSats: row.amountSats,
    feeMsats: row.feeMsats,
    status: row.status,
    reason: row.reason,
    dueAt: row.dueAt,
    paidAt: row.paidAt,
    settlementPaymentHash: row.settlementPaymentHash ?? row.invoiceRef,
    apiKeyId: row.apiKeyId,
    apiKeyLabel: row.apiKeyLabel,
    apiKeyBusinessName: row.apiKeyBusinessName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function latestBitcoin(row: PaymentIntentWithAttempts): BitcoinPaymentAttempt | undefined {
  return row.bitcoinAttempts?.[0];
}

function latestLightning(row: PaymentIntentWithAttempts): LightningPaymentAttempt | undefined {
  return row.lightningAttempts?.[0];
}

export function mapPaymentIntent(row: PaymentIntentWithAttempts): PaymentIntentRecord {
  const bitcoin = latestBitcoin(row);
  const lightning = latestLightning(row);
  const planKind =
    row.planKind === 'MERCHANT_PAID_PERIODIC' ? 'MERCHANT_PAID_PERIODIC' : 'DUAL_OUTPUT';
  return {
    id: row.id,
    merchantId: row.merchantId,
    status: row.status as PaymentStatus,
    rail: row.rail as PaymentRail,
    feeMode: row.feeMode as FeeMode,
    lightningFeeStrategy: row.lightningFeeStrategy as LightningFeeStrategy,
    merchantAmountSats: row.merchantAmountSats,
    feeAmountSats: row.feeAmountSats,
    totalAmountSats: row.totalAmountSats,
    feeBps: row.feeBps,
    feeMsats: row.feeMsats,
    requiredConfirmations: row.requiredConfirmations,
    merchantPaymentStatus: row.merchantPaymentStatus,
    feePaymentStatus: row.feePaymentStatus,
    settlementStatus: row.settlementStatus as PaymentStatus,
    fiatAmountMinor: row.fiatAmountMinor,
    fiatCurrency: row.fiatCurrency,
    exchangeRateMinorPerBtc: row.exchangeRateMinorPerBtc,
    quoteId: row.quoteId,
    quoteExpiresAt: row.quoteExpiresAt,
    idempotencyKey: row.idempotencyKey,
    externalOrderId: row.externalOrderId,
    metadata: asJsonObject(row.metadata),
    checkoutUrl: row.checkoutUrl,
    expiresAt: row.expiresAt,
    planKind,
    feeBelowDust: row.feeBelowDust || bitcoin?.feeBelowDust === true,
    dustThresholdSats: row.dustThresholdSats ?? bitcoin?.dustThresholdSats ?? null,
    feeObligationId: row.feeObligationId,
    merchantAddress: row.merchantAddress ?? bitcoin?.merchantAddress ?? null,
    feeAddress: row.feeAddress ?? bitcoin?.feeAddress ?? null,
    onchainUri: row.onchainUri,
    lightningMerchantInvoice: row.lightningMerchantInvoice ?? lightning?.paymentRequest ?? null,
    lightningFeeInvoice: row.lightningFeeInvoice ?? lightning?.feePaymentRequest ?? null,
    lightningMerchantPaymentHash: row.lightningMerchantPaymentHash ?? lightning?.paymentHash ?? null,
    lightningFeePaymentHash: row.lightningFeePaymentHash ?? lightning?.feePaymentHash ?? null,
    lightningMerchantNodePubkey:
      row.lightningMerchantNodePubkey ?? lightning?.merchantNodePubkey ?? null,
    lightningFeeNodePubkey: row.lightningFeeNodePubkey ?? lightning?.feeNodePubkey ?? null,
    apiKeyId: row.apiKeyId,
    apiKeyLabel: row.apiKeyLabel,
    apiKeyBusinessName: row.apiKeyBusinessName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const PAYMENT_ATTEMPT_INCLUDE = {
  bitcoinAttempts: { orderBy: { createdAt: 'desc' as const }, take: 1 },
  lightningAttempts: { orderBy: { createdAt: 'desc' as const }, take: 1 },
} as const;
