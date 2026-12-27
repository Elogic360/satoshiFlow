import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import type { PrismaClient } from '@satoshiflow/database';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
} from '@satoshiflow/database';
import type {
  ReconciliationDiscrepancyRecord,
  ReconciliationRunRecord,
  ReconciliationSummary,
} from '@satoshiflow/database';
import type {
  InstallmentPlanStatus,
  OutboxEventStatus,
  PaymentStatus,
  SubscriptionStatus,
  WebhookEventType,
} from '@satoshiflow/contracts';
import type { MerchantUserRole } from '@satoshiflow/validation';
import { Prisma } from '@prisma/client';
import {
  PAYMENT_ATTEMPT_INCLUDE,
  asJsonObject,
  mapApiKey,
  mapBitcoinAttempt,
  mapFeeObligation,
  mapLightningAttempt,
  mapMerchant,
  mapPaymentIntent,
  mapUser,
  mapWallet,
  toInputJson,
} from './prisma-mappers.js';
import type {
  ApiKeyRecord,
  AppStore,
  BillingPlanRecord,
  BitcoinAttemptRecord,
  EnqueueOutboxStoreResult,
  FeeObligationRecord,
  IdempotencyRecord,
  InstallmentPaymentRecord,
  InstallmentPlanRecord,
  LedgerJournalRecord,
  LightningAttemptRecord,
  MerchantRecord,
  MerchantUserRecord,
  MicroCreditAccountRecord,
  MicroCreditLedgerEntryRecord,
  MicroCreditPendingTopupRecord,
  OutboxEventStoreRecord,
  PaymentIntentRecord,
  PaymentMandateRecord,
  SubscriptionCycleRecord,
  SubscriptionRecord,
  WalletConfigRecord,
  WebhookDeliveryRecord,
  WebhookEndpointRecord,
} from './types.js';

const OPEN_FOR_EXPIRY: PaymentStatus[] = [
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'UNDERPAID',
  'REPLACED',
];

function conflict(message: string): Error {
  return Object.assign(new Error(message), { code: 'CONFLICT' });
}

function notFound(message: string): Error {
  return Object.assign(new Error(message), { code: 'NOT_FOUND' });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function paginateById<T extends { id: string }>(
  items: T[],
  options: { cursor?: string; limit: number },
): { items: T[]; nextCursor: string | null } {
  let pageItems = items;
  if (options.cursor) {
    const idx = pageItems.findIndex((item) => item.id === options.cursor);
    pageItems = idx >= 0 ? pageItems.slice(idx + 1) : pageItems;
  }
  const page = pageItems.slice(0, options.limit);
  const nextCursor =
    pageItems.length > options.limit ? (page[page.length - 1]?.id ?? null) : null;
  return { items: page, nextCursor };
}

function mapMicroCreditAccount(row: {
  id: string;
  merchantId: string;
  customerRef: string;
  balanceMsats: bigint;
  totalCreditedMsats: bigint;
  totalDebitedMsats: bigint;
  apiKeyId: string | null;
  apiKeyLabel: string | null;
  apiKeyBusinessName: string | null;
  createdAt: Date;
  updatedAt: Date;
}): MicroCreditAccountRecord {
  return { ...row };
}

function mapMicroCreditEntry(row: {
  id: string;
  accountId: string;
  direction: 'CREDIT' | 'DEBIT';
  amountMsats: bigint;
  idempotencyKey: string;
  paymentIntentId: string | null;
  memo: string | null;
  createdAt: Date;
}): MicroCreditLedgerEntryRecord {
  return { ...row };
}

function mapPendingTopup(row: {
  id: string;
  accountId: string;
  merchantId: string;
  paymentIntentId: string;
  amountMsats: bigint;
  credited: boolean;
  createdAt: Date;
  creditedAt: Date | null;
}): MicroCreditPendingTopupRecord {
  return { ...row };
}

function mapBillingPlan(row: {
  id: string;
  merchantId: string;
  name: string;
  description: string | null;
  kind: BillingPlanRecord['kind'];
  interval: BillingPlanRecord['interval'];
  amountMinor: bigint;
  currency: string;
  defaultFxPolicy: BillingPlanRecord['defaultFxPolicy'];
  gracePeriodDays: number;
  active: boolean;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}): BillingPlanRecord {
  return { ...row, metadata: asJsonObject(row.metadata) };
}

function mapMandate(row: {
  id: string;
  merchantId: string;
  customerRef: string;
  nwcSecretRef: string;
  nwcPubkeyHint: string | null;
  maxAmountMsat: bigint;
  period: PaymentMandateRecord['period'];
  spentMsatInPeriod: bigint;
  periodStartedAt: Date;
  status: PaymentMandateRecord['status'];
  expiresAt: Date | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}): PaymentMandateRecord {
  return { ...row, metadata: asJsonObject(row.metadata) };
}

function mapSubscription(row: {
  id: string;
  merchantId: string;
  planId: string;
  customerRef: string;
  mandateId: string | null;
  status: SubscriptionRecord['status'];
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  nextBillingAt: Date;
  dunningAttemptCount: number;
  graceEndsAt: Date | null;
  cancelledAt: Date | null;
  metadata: Prisma.JsonValue | null;
  apiKeyId: string | null;
  apiKeyLabel: string | null;
  apiKeyBusinessName: string | null;
  createdAt: Date;
  updatedAt: Date;
}): SubscriptionRecord {
  return { ...row, metadata: asJsonObject(row.metadata) };
}

function mapCycle(row: SubscriptionCycleRecord): SubscriptionCycleRecord {
  return { ...row };
}

function mapInstallmentPlan(row: {
  id: string;
  merchantId: string;
  planId: string | null;
  customerRef: string;
  status: InstallmentPlanRecord['status'];
  targetAmountMinor: bigint;
  currency: string;
  fxPolicy: InstallmentPlanRecord['fxPolicy'];
  targetMsat: bigint;
  paidMsat: bigint;
  paidMinor: bigint;
  overpaidMsat: bigint;
  feeMsatAccrued: bigint;
  feeBps: number;
  expiresAt: Date | null;
  version: number;
  idempotencyKey: string;
  metadata: Prisma.JsonValue | null;
  apiKeyId: string | null;
  apiKeyLabel: string | null;
  apiKeyBusinessName: string | null;
  createdAt: Date;
  updatedAt: Date;
}): InstallmentPlanRecord {
  return { ...row, metadata: asJsonObject(row.metadata) };
}

function mapInstallmentPayment(row: {
  id: string;
  installmentPlanId: string;
  paymentIntentId: string | null;
  amountMinor: bigint | null;
  amountMsat: bigint;
  feeMsat: bigint;
  settled: boolean;
  settledAt: Date | null;
  idempotencyKey: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}): InstallmentPaymentRecord {
  return { ...row, metadata: asJsonObject(row.metadata) };
}

function mapWebhookEndpoint(row: {
  id: string;
  merchantId: string;
  url: string;
  secret: string;
  eventTypes: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): WebhookEndpointRecord {
  return { ...row, eventTypes: row.eventTypes as WebhookEventType[] };
}

function mapWebhookDelivery(row: {
  id: string;
  webhookEndpointId: string;
  eventType: string;
  eventId: string;
  payload: Prisma.JsonValue;
  status: WebhookDeliveryRecord['status'];
  statusCode: number | null;
  attempts: number;
  nextAttemptAt: Date | null;
  lastError: string | null;
  evidenceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}): WebhookDeliveryRecord {
  return {
    ...row,
    eventType: row.eventType as WebhookEventType,
    payload: asJsonObject(row.payload) ?? {},
  };
}

function mapOutbox(row: {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  status: string;
  attempts: number;
  availableAt: Date;
  publishedAt: Date | null;
  lastError: string | null;
  idempotencyKey: string;
  createdAt: Date;
  updatedAt: Date;
}): OutboxEventStoreRecord {
  return {
    ...row,
    payload: asJsonObject(row.payload) ?? {},
    status: row.status as OutboxEventStatus,
  };
}

function mapIdempotency(row: {
  id: string;
  scope: string;
  key: string;
  requestHash: string | null;
  responseJson: Prisma.JsonValue | null;
  statusCode: number | null;
  createdAt: Date;
  expiresAt: Date | null;
}): IdempotencyRecord {
  return {
    id: row.id,
    scope: row.scope,
    key: row.key,
    requestHash: row.requestHash ?? '',
    responseJson: row.responseJson,
    statusCode: row.statusCode ?? 0,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}

function mapReconciliationRun(row: {
  id: string;
  merchantId: string | null;
  status: ReconciliationRunRecord['status'];
  startedAt: Date;
  finishedAt: Date | null;
  summary: Prisma.JsonValue | null;
}): ReconciliationRunRecord {
  return {
    id: row.id,
    merchantId: row.merchantId,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    summary: (asJsonObject(row.summary) as ReconciliationSummary | null) ?? null,
  };
}

function mapDiscrepancy(row: {
  id: string;
  runId: string;
  paymentIntentId: string | null;
  kind: string;
  expectedJson: Prisma.JsonValue | null;
  observedJson: Prisma.JsonValue | null;
  status: ReconciliationDiscrepancyRecord['status'];
  notes: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}): ReconciliationDiscrepancyRecord {
  return {
    id: row.id,
    runId: row.runId,
    paymentIntentId: row.paymentIntentId,
    kind: row.kind,
    expectedJson: asJsonObject(row.expectedJson),
    observedJson: asJsonObject(row.observedJson),
    status: row.status,
    notes: row.notes,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  };
}

export class PrismaStore implements AppStore {
  constructor(private readonly prisma: PrismaClient) {}

  private async loadPayment(paymentId: string): Promise<PaymentIntentRecord | null> {
    const row = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentId },
      include: PAYMENT_ATTEMPT_INCLUDE,
    });
    return row ? mapPaymentIntent(row) : null;
  }

  private async ensureLedgerAccount(code: string, merchantId: string): Promise<string> {
    const existing = await this.prisma.ledgerAccount.findUnique({ where: { code } });
    if (existing) {
      return existing.id;
    }
    const isPlatform = code.startsWith('PLATFORM_');
    const isMerchantReceipt = code === merchantDirectReceiptCode(merchantId);
    const isMerchantContra = code === merchantDirectContraCode(merchantId);
    const created = await this.prisma.ledgerAccount.create({
      data: {
        id: createPrefixedId('lac'),
        merchantId: isPlatform ? null : merchantId,
        code,
        name: code,
        type: isMerchantReceipt
          ? 'CONTROL'
          : code === PLATFORM_ACCOUNT_CODES.FEE_ASSET
            ? 'ASSET'
            : code === PLATFORM_ACCOUNT_CODES.FEE_REVENUE
              ? 'REVENUE'
              : 'CONTROL',
        custodyScope: isPlatform
          ? code === PLATFORM_ACCOUNT_CODES.CONTROL_CLEARING
            ? 'PLATFORM_CONTROL'
            : 'PLATFORM_FEE'
          : isMerchantContra
            ? 'MERCHANT_NON_CUSTODIAL'
            : 'MERCHANT_NON_CUSTODIAL',
        currency: 'BTC',
      },
    });
    return created.id;
  }

  private async mapJournal(row: {
    id: string;
    merchantId: string | null;
    idempotencyKey: string;
    paymentIntentId: string | null;
    journalCode: string;
    description: string | null;
    apiKeyId: string | null;
    apiKeyLabel: string | null;
    apiKeyBusinessName: string | null;
    createdAt: Date;
    paymentIntent?: { merchantId: string } | null;
    lines: Array<{
      direction: 'DEBIT' | 'CREDIT';
      amountSats: bigint;
      memo: string | null;
      account: { code: string };
    }>;
  }): Promise<LedgerJournalRecord> {
    return {
      id: row.id,
      merchantId: row.merchantId ?? row.paymentIntent?.merchantId ?? '',
      idempotencyKey: row.idempotencyKey,
      paymentIntentId: row.paymentIntentId,
      journalCode: row.journalCode,
      description: row.description,
      apiKeyId: row.apiKeyId,
      apiKeyLabel: row.apiKeyLabel,
      apiKeyBusinessName: row.apiKeyBusinessName,
      createdAt: row.createdAt,
      lines: row.lines.map((line) => ({
        accountCode: line.account.code,
        direction: line.direction,
        amountSats: line.amountSats,
        memo: line.memo,
      })),
    };
  }

  async createMerchant(input: {
    name: string;
    slug: string;
    email: string;
    passwordHash: string;
    role?: MerchantUserRole;
  }): Promise<{ merchant: MerchantRecord; user: MerchantUserRecord }> {
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const merchant = await tx.merchant.create({
          data: {
            id: createPrefixedId('mer'),
            name: input.name,
            slug: input.slug,
          },
        });
        const user = await tx.merchantUser.create({
          data: {
            id: createPrefixedId('usr'),
            merchantId: merchant.id,
            email: input.email.toLowerCase(),
            passwordHash: input.passwordHash,
            role: input.role ?? 'OWNER',
          },
        });
        return { merchant, user };
      });
      return { merchant: mapMerchant(result.merchant), user: mapUser(result.user) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Merchant slug or email already exists');
      }
      throw error;
    }
  }

  async findUserByEmail(email: string): Promise<MerchantUserRecord | null> {
    const row = await this.prisma.merchantUser.findUnique({
      where: { email: email.toLowerCase() },
    });
    return row ? mapUser(row) : null;
  }

  async findUserById(id: string): Promise<MerchantUserRecord | null> {
    const row = await this.prisma.merchantUser.findUnique({ where: { id } });
    return row ? mapUser(row) : null;
  }

  async findMerchantById(id: string): Promise<MerchantRecord | null> {
    const row = await this.prisma.merchant.findUnique({ where: { id } });
    return row ? mapMerchant(row) : null;
  }

  async findMerchantBySlug(slug: string): Promise<MerchantRecord | null> {
    const row = await this.prisma.merchant.findUnique({ where: { slug } });
    return row ? mapMerchant(row) : null;
  }

  async createUser(input: {
    merchantId: string;
    email: string;
    passwordHash: string;
    role: MerchantUserRole;
  }): Promise<MerchantUserRecord> {
    const merchant = await this.prisma.merchant.findUnique({ where: { id: input.merchantId } });
    if (!merchant) {
      throw notFound('Merchant not found');
    }
    try {
      const user = await this.prisma.merchantUser.create({
        data: {
          id: createPrefixedId('usr'),
          merchantId: input.merchantId,
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          role: input.role,
        },
      });
      return mapUser(user);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Email already registered');
      }
      throw error;
    }
  }

  async createApiKey(
    record: Omit<ApiKeyRecord, 'id' | 'createdAt' | 'lastUsedAt' | 'revokedAt' | 'label' | 'businessName'> & {
      id?: string;
      label?: string | null;
      businessName?: string | null;
    },
  ): Promise<ApiKeyRecord> {
    const created = await this.prisma.apiKey.create({
      data: {
        id: record.id ?? createPrefixedId('key'),
        merchantId: record.merchantId,
        keyHash: record.keyHash,
        prefix: record.prefix,
        label: record.label ?? null,
        businessName: record.businessName ?? null,
        scopes: record.scopes,
        isLive: record.isLive,
        expiresAt: record.expiresAt,
      },
    });
    return mapApiKey(created);
  }

  async listApiKeys(merchantId: string): Promise<ApiKeyRecord[]> {
    const rows = await this.prisma.apiKey.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapApiKey);
  }

  async findApiKeyByPrefix(prefix: string): Promise<ApiKeyRecord | null> {
    const row = await this.prisma.apiKey.findFirst({ where: { prefix } });
    return row ? mapApiKey(row) : null;
  }

  async findApiKeyById(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord | null> {
    const row = await this.prisma.apiKey.findUnique({ where: { id: apiKeyId } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapApiKey(row);
  }

  async revokeApiKey(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord | null> {
    const existing = await this.findApiKeyById(merchantId, apiKeyId);
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { revokedAt: new Date() },
    });
    return mapApiKey(updated);
  }

  async touchApiKey(apiKeyId: string): Promise<void> {
    await this.prisma.apiKey.updateMany({
      where: { id: apiKeyId },
      data: { lastUsedAt: new Date() },
    });
  }

  async upsertWalletConfig(
    merchantId: string,
    patch: Partial<Omit<WalletConfigRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<WalletConfigRecord> {
    const existing = await this.prisma.merchantWalletConfig.findUnique({ where: { merchantId } });
    if (existing) {
      const updated = await this.prisma.merchantWalletConfig.update({
        where: { merchantId },
        data: patch,
      });
      return mapWallet(updated);
    }
    const created = await this.prisma.merchantWalletConfig.create({
      data: {
        id: createPrefixedId('wal'),
        merchantId,
        onchainDescriptor: patch.onchainDescriptor ?? null,
        onchainNetwork: patch.onchainNetwork ?? null,
        preferredScriptType: patch.preferredScriptType ?? null,
        derivationIndex: patch.derivationIndex ?? 0,
        lightningNodePubkey: patch.lightningNodePubkey ?? null,
        lightningEndpoint: patch.lightningEndpoint ?? null,
        lightningTlsCertFingerprint: patch.lightningTlsCertFingerprint ?? null,
        lightningSecretRef: patch.lightningSecretRef ?? null,
        lightningImplementation: patch.lightningImplementation ?? null,
      },
    });
    return mapWallet(created);
  }

  async getWalletConfig(merchantId: string): Promise<WalletConfigRecord | null> {
    const row = await this.prisma.merchantWalletConfig.findUnique({ where: { merchantId } });
    return row ? mapWallet(row) : null;
  }

  async allocateDerivationIndex(merchantId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const wallet = await tx.merchantWalletConfig.findUnique({ where: { merchantId } });
      if (!wallet) {
        await tx.merchantWalletConfig.create({
          data: {
            id: createPrefixedId('wal'),
            merchantId,
            derivationIndex: 1,
          },
        });
        return 0;
      }
      const index = wallet.derivationIndex;
      await tx.merchantWalletConfig.update({
        where: { merchantId },
        data: { derivationIndex: index + 1 },
      });
      return index;
    });
  }

  async createPayment(
    record: Omit<
      PaymentIntentRecord,
      | 'createdAt'
      | 'updatedAt'
      | 'feeMsats'
      | 'requiredConfirmations'
      | 'apiKeyId'
      | 'apiKeyLabel'
      | 'apiKeyBusinessName'
    > & {
      feeMsats?: bigint | null;
      requiredConfirmations?: number;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ): Promise<PaymentIntentRecord> {
    const created = await this.prisma.paymentIntent.create({
      data: this.buildPaymentCreateData(record),
      include: PAYMENT_ATTEMPT_INCLUDE,
    });
    return mapPaymentIntent(created);
  }

  async createPaymentWithFeeObligation(
    payment: Omit<
      PaymentIntentRecord,
      | 'createdAt'
      | 'updatedAt'
      | 'feeMsats'
      | 'requiredConfirmations'
      | 'apiKeyId'
      | 'apiKeyLabel'
      | 'apiKeyBusinessName'
    > & {
      feeMsats?: bigint | null;
      requiredConfirmations?: number;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
    feeObligation: (Omit<
      FeeObligationRecord,
      | 'createdAt'
      | 'updatedAt'
      | 'feeMsats'
      | 'settlementPaymentHash'
      | 'apiKeyId'
      | 'apiKeyLabel'
      | 'apiKeyBusinessName'
    > & {
      feeMsats?: bigint | null;
      settlementPaymentHash?: string | null;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    }) | null,
  ): Promise<{ payment: PaymentIntentRecord; feeObligation: FeeObligationRecord | null }> {
    return this.prisma.$transaction(async (tx) => {
      // PaymentIntent row first — required by FeeObligation_paymentIntentId_fkey.
      const createdPayment = await tx.paymentIntent.create({
        data: this.buildPaymentCreateData(payment),
        include: PAYMENT_ATTEMPT_INCLUDE,
      });

      if (!feeObligation) {
        return { payment: mapPaymentIntent(createdPayment), feeObligation: null };
      }

      const createdObligation = await tx.feeObligation.create({
        data: {
          id: feeObligation.id,
          merchantId: feeObligation.merchantId,
          paymentIntentId: createdPayment.id,
          amountSats: feeObligation.amountSats,
          feeMsats: feeObligation.feeMsats ?? null,
          status: feeObligation.status,
          reason: feeObligation.reason,
          dueAt: feeObligation.dueAt,
          paidAt: feeObligation.paidAt,
          settlementPaymentHash: feeObligation.settlementPaymentHash ?? null,
          invoiceRef: feeObligation.settlementPaymentHash ?? null,
          apiKeyId: feeObligation.apiKeyId ?? null,
          apiKeyLabel: feeObligation.apiKeyLabel ?? null,
          apiKeyBusinessName: feeObligation.apiKeyBusinessName ?? null,
        },
      });

      const linked = await tx.paymentIntent.update({
        where: { id: createdPayment.id },
        data: {
          feeObligationId: createdObligation.id,
          feePaymentStatus: 'FEE_OBLIGATION_RECORDED',
        },
        include: PAYMENT_ATTEMPT_INCLUDE,
      });

      return {
        payment: mapPaymentIntent(linked),
        feeObligation: mapFeeObligation(createdObligation),
      };
    });
  }

  private buildPaymentCreateData(
    record: Omit<
      PaymentIntentRecord,
      | 'createdAt'
      | 'updatedAt'
      | 'feeMsats'
      | 'requiredConfirmations'
      | 'apiKeyId'
      | 'apiKeyLabel'
      | 'apiKeyBusinessName'
    > & {
      feeMsats?: bigint | null;
      requiredConfirmations?: number;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ) {
    return {
      id: record.id,
      merchantId: record.merchantId,
      status: record.status,
      rail: record.rail,
      feeMode: record.feeMode,
      lightningFeeStrategy: record.lightningFeeStrategy,
      merchantAmountSats: record.merchantAmountSats,
      feeAmountSats: record.feeAmountSats,
      totalAmountSats: record.totalAmountSats,
      feeBps: record.feeBps,
      feeMsats: record.feeMsats ?? null,
      requiredConfirmations: record.requiredConfirmations ?? 1,
      merchantPaymentStatus: record.merchantPaymentStatus as
        | 'PENDING'
        | 'DETECTED'
        | 'CONFIRMING'
        | 'SETTLED'
        | 'FAILED'
        | 'FEE_OBLIGATION_RECORDED'
        | 'SKIPPED',
      feePaymentStatus: record.feePaymentStatus as
        | 'PENDING'
        | 'DETECTED'
        | 'CONFIRMING'
        | 'SETTLED'
        | 'FAILED'
        | 'FEE_OBLIGATION_RECORDED'
        | 'SKIPPED',
      settlementStatus: record.settlementStatus,
      fiatAmountMinor: record.fiatAmountMinor,
      fiatCurrency: record.fiatCurrency,
      exchangeRateMinorPerBtc: record.exchangeRateMinorPerBtc,
      quoteId: record.quoteId,
      quoteExpiresAt: record.quoteExpiresAt,
      idempotencyKey: record.idempotencyKey,
      externalOrderId: record.externalOrderId,
      metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
      checkoutUrl: record.checkoutUrl,
      expiresAt: record.expiresAt,
      planKind: record.planKind,
      feeBelowDust: record.feeBelowDust,
      dustThresholdSats: record.dustThresholdSats,
      feeObligationId: record.feeObligationId,
      merchantAddress: record.merchantAddress,
      feeAddress: record.feeAddress,
      onchainUri: record.onchainUri,
      lightningMerchantInvoice: record.lightningMerchantInvoice,
      lightningFeeInvoice: record.lightningFeeInvoice,
      lightningMerchantPaymentHash: record.lightningMerchantPaymentHash,
      lightningFeePaymentHash: record.lightningFeePaymentHash,
      lightningMerchantNodePubkey: record.lightningMerchantNodePubkey,
      lightningFeeNodePubkey: record.lightningFeeNodePubkey,
      apiKeyId: record.apiKeyId ?? null,
      apiKeyLabel: record.apiKeyLabel ?? null,
      apiKeyBusinessName: record.apiKeyBusinessName ?? null,
    };
  }

  async getPayment(merchantId: string, paymentId: string): Promise<PaymentIntentRecord | null> {
    const payment = await this.loadPayment(paymentId);
    if (!payment || payment.merchantId !== merchantId) {
      return null;
    }
    return payment;
  }

  async getPaymentById(paymentId: string): Promise<PaymentIntentRecord | null> {
    return this.loadPayment(paymentId);
  }

  async getPaymentByIdempotency(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<PaymentIntentRecord | null> {
    const row = await this.prisma.paymentIntent.findUnique({
      where: { merchantId_idempotencyKey: { merchantId, idempotencyKey } },
      include: PAYMENT_ATTEMPT_INCLUDE,
    });
    return row ? mapPaymentIntent(row) : null;
  }

  async listPayments(
    merchantId: string,
    options: { cursor?: string; limit: number; status?: PaymentStatus; apiKeyId?: string },
  ): Promise<{ items: PaymentIntentRecord[]; nextCursor: string | null }> {
    const rows = await this.prisma.paymentIntent.findMany({
      where: {
        merchantId,
        ...(options.status ? { status: options.status } : {}),
        ...(options.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
      include: PAYMENT_ATTEMPT_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return paginateById(rows.map(mapPaymentIntent), options);
  }

  async updatePaymentStatus(
    merchantId: string,
    paymentId: string,
    status: PaymentStatus,
  ): Promise<PaymentIntentRecord | null> {
    return this.patchPayment(merchantId, paymentId, { status, settlementStatus: status });
  }

  async patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<
      Omit<PaymentIntentRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'>
    >,
  ): Promise<PaymentIntentRecord | null> {
    const existing = await this.getPayment(merchantId, paymentId);
    if (!existing) {
      return null;
    }
    const data: Prisma.PaymentIntentUpdateInput = {};
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.rail !== undefined) data.rail = patch.rail;
    if (patch.feeMode !== undefined) data.feeMode = patch.feeMode;
    if (patch.lightningFeeStrategy !== undefined) data.lightningFeeStrategy = patch.lightningFeeStrategy;
    if (patch.merchantAmountSats !== undefined) data.merchantAmountSats = patch.merchantAmountSats;
    if (patch.feeAmountSats !== undefined) data.feeAmountSats = patch.feeAmountSats;
    if (patch.totalAmountSats !== undefined) data.totalAmountSats = patch.totalAmountSats;
    if (patch.feeBps !== undefined) data.feeBps = patch.feeBps;
    if (patch.feeMsats !== undefined) data.feeMsats = patch.feeMsats;
    if (patch.requiredConfirmations !== undefined) data.requiredConfirmations = patch.requiredConfirmations;
    if (patch.merchantPaymentStatus !== undefined) {
      data.merchantPaymentStatus =
        patch.merchantPaymentStatus as NonNullable<
          Prisma.PaymentIntentUpdateInput['merchantPaymentStatus']
        >;
    }
    if (patch.feePaymentStatus !== undefined) {
      data.feePaymentStatus = patch.feePaymentStatus as NonNullable<
        Prisma.PaymentIntentUpdateInput['feePaymentStatus']
      >;
    }
    if (patch.settlementStatus !== undefined) data.settlementStatus = patch.settlementStatus;
    if (patch.fiatAmountMinor !== undefined) data.fiatAmountMinor = patch.fiatAmountMinor;
    if (patch.fiatCurrency !== undefined) data.fiatCurrency = patch.fiatCurrency;
    if (patch.exchangeRateMinorPerBtc !== undefined) {
      data.exchangeRateMinorPerBtc = patch.exchangeRateMinorPerBtc;
    }
    if (patch.quoteId !== undefined) data.quoteId = patch.quoteId;
    if (patch.quoteExpiresAt !== undefined) data.quoteExpiresAt = patch.quoteExpiresAt;
    if (patch.externalOrderId !== undefined) data.externalOrderId = patch.externalOrderId;
    if (patch.metadata !== undefined) data.metadata = toInputJson(patch.metadata) ?? Prisma.JsonNull;
    if (patch.checkoutUrl !== undefined) data.checkoutUrl = patch.checkoutUrl;
    if (patch.expiresAt !== undefined) data.expiresAt = patch.expiresAt;
    if (patch.planKind !== undefined) data.planKind = patch.planKind;
    if (patch.feeBelowDust !== undefined) data.feeBelowDust = patch.feeBelowDust;
    if (patch.dustThresholdSats !== undefined) data.dustThresholdSats = patch.dustThresholdSats;
    if (patch.feeObligationId !== undefined) data.feeObligationId = patch.feeObligationId;
    if (patch.merchantAddress !== undefined) data.merchantAddress = patch.merchantAddress;
    if (patch.feeAddress !== undefined) data.feeAddress = patch.feeAddress;
    if (patch.onchainUri !== undefined) data.onchainUri = patch.onchainUri;
    if (patch.lightningMerchantInvoice !== undefined) {
      data.lightningMerchantInvoice = patch.lightningMerchantInvoice;
    }
    if (patch.lightningFeeInvoice !== undefined) data.lightningFeeInvoice = patch.lightningFeeInvoice;
    if (patch.lightningMerchantPaymentHash !== undefined) {
      data.lightningMerchantPaymentHash = patch.lightningMerchantPaymentHash;
    }
    if (patch.lightningFeePaymentHash !== undefined) {
      data.lightningFeePaymentHash = patch.lightningFeePaymentHash;
    }
    if (patch.lightningMerchantNodePubkey !== undefined) {
      data.lightningMerchantNodePubkey = patch.lightningMerchantNodePubkey;
    }
    if (patch.lightningFeeNodePubkey !== undefined) {
      data.lightningFeeNodePubkey = patch.lightningFeeNodePubkey;
    }
    if (patch.apiKeyId !== undefined) {
      data.apiKey = patch.apiKeyId ? { connect: { id: patch.apiKeyId } } : { disconnect: true };
    }
    if (patch.apiKeyLabel !== undefined) data.apiKeyLabel = patch.apiKeyLabel;
    if (patch.apiKeyBusinessName !== undefined) data.apiKeyBusinessName = patch.apiKeyBusinessName;

    await this.prisma.paymentIntent.update({
      where: { id: paymentId },
      data,
    });
    const updated = await this.loadPayment(paymentId);
    const nextStatus = updated?.status;
    if (nextStatus === 'PAID' || nextStatus === 'ACCOUNTED') {
      await this.settleMicroCreditTopupFromPayment(paymentId);
    }
    return updated;
  }

  async createFeeObligation(
    record: Omit<
      FeeObligationRecord,
      | 'createdAt'
      | 'updatedAt'
      | 'feeMsats'
      | 'settlementPaymentHash'
      | 'apiKeyId'
      | 'apiKeyLabel'
      | 'apiKeyBusinessName'
    > & {
      feeMsats?: bigint | null;
      settlementPaymentHash?: string | null;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ): Promise<FeeObligationRecord> {
    const created = await this.prisma.feeObligation.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        paymentIntentId: record.paymentIntentId,
        amountSats: record.amountSats,
        feeMsats: record.feeMsats ?? null,
        status: record.status,
        reason: record.reason,
        dueAt: record.dueAt,
        paidAt: record.paidAt,
        settlementPaymentHash: record.settlementPaymentHash ?? null,
        invoiceRef: record.settlementPaymentHash ?? null,
        apiKeyId: record.apiKeyId ?? null,
        apiKeyLabel: record.apiKeyLabel ?? null,
        apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      },
    });
    return mapFeeObligation(created);
  }

  async getFeeObligation(merchantId: string, id: string): Promise<FeeObligationRecord | null> {
    const row = await this.prisma.feeObligation.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapFeeObligation(row);
  }

  async getFeeObligationById(id: string): Promise<FeeObligationRecord | null> {
    const row = await this.prisma.feeObligation.findUnique({ where: { id } });
    return row ? mapFeeObligation(row) : null;
  }

  async listFeeObligations(
    merchantId: string,
    options?: { apiKeyId?: string },
  ): Promise<FeeObligationRecord[]> {
    const rows = await this.prisma.feeObligation.findMany({
      where: {
        merchantId,
        ...(options?.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapFeeObligation);
  }

  async updateFeeObligation(
    id: string,
    patch: Partial<Omit<FeeObligationRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FeeObligationRecord | null> {
    const existing = await this.prisma.feeObligation.findUnique({ where: { id } });
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.feeObligation.update({
      where: { id },
      data: {
        ...(patch.paymentIntentId !== undefined ? { paymentIntentId: patch.paymentIntentId } : {}),
        ...(patch.amountSats !== undefined ? { amountSats: patch.amountSats } : {}),
        ...(patch.feeMsats !== undefined ? { feeMsats: patch.feeMsats } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.reason !== undefined ? { reason: patch.reason } : {}),
        ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
        ...(patch.paidAt !== undefined ? { paidAt: patch.paidAt } : {}),
        ...(patch.settlementPaymentHash !== undefined
          ? {
              settlementPaymentHash: patch.settlementPaymentHash,
              invoiceRef: patch.settlementPaymentHash,
            }
          : {}),
        ...(patch.apiKeyId !== undefined ? { apiKeyId: patch.apiKeyId } : {}),
        ...(patch.apiKeyLabel !== undefined ? { apiKeyLabel: patch.apiKeyLabel } : {}),
        ...(patch.apiKeyBusinessName !== undefined
          ? { apiKeyBusinessName: patch.apiKeyBusinessName }
          : {}),
      },
    });
    if (existing.status !== 'PAID' && updated.status === 'PAID') {
      metrics.recordFeeObligation('settled');
    }
    return mapFeeObligation(updated);
  }

  async upsertMicroCreditAccount(input: {
    merchantId: string;
    customerRef: string;
    apiKeyId?: string | null;
    apiKeyLabel?: string | null;
    apiKeyBusinessName?: string | null;
  }): Promise<MicroCreditAccountRecord> {
    const existing = await this.prisma.microCreditAccount.findUnique({
      where: {
        merchantId_customerRef: { merchantId: input.merchantId, customerRef: input.customerRef },
      },
    });
    if (existing) {
      return mapMicroCreditAccount(existing);
    }
    const created = await this.prisma.microCreditAccount.create({
      data: {
        id: createPrefixedId('mca'),
        merchantId: input.merchantId,
        customerRef: input.customerRef,
        apiKeyId: input.apiKeyId ?? null,
        apiKeyLabel: input.apiKeyLabel ?? null,
        apiKeyBusinessName: input.apiKeyBusinessName ?? null,
      },
    });
    return mapMicroCreditAccount(created);
  }

  async getMicroCreditAccount(
    merchantId: string,
    accountId: string,
  ): Promise<MicroCreditAccountRecord | null> {
    const row = await this.prisma.microCreditAccount.findUnique({ where: { id: accountId } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapMicroCreditAccount(row);
  }

  async listMicroCreditAccounts(
    merchantId: string,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditAccountRecord[]> {
    const rows = await this.prisma.microCreditAccount.findMany({
      where: {
        merchantId,
        ...(options?.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
    });
    return rows.map(mapMicroCreditAccount);
  }

  async listMicroCreditEntries(
    accountId: string,
    limit = 20,
  ): Promise<MicroCreditLedgerEntryRecord[]> {
    const rows = await this.prisma.microCreditLedgerEntry.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(mapMicroCreditEntry);
  }

  async getMicroCreditEntryByIdempotency(
    idempotencyKey: string,
  ): Promise<MicroCreditLedgerEntryRecord | null> {
    const row = await this.prisma.microCreditLedgerEntry.findUnique({ where: { idempotencyKey } });
    return row ? mapMicroCreditEntry(row) : null;
  }

  async debitMicroCredit(input: {
    merchantId: string;
    accountId: string;
    amountMsats: bigint;
    idempotencyKey: string;
    paymentIntentId?: string | null;
    memo?: string | null;
  }): Promise<{
    account: MicroCreditAccountRecord;
    entry: MicroCreditLedgerEntryRecord;
    replay: boolean;
  } | null> {
    const existingEntry = await this.getMicroCreditEntryByIdempotency(input.idempotencyKey);
    if (existingEntry) {
      const account = await this.prisma.microCreditAccount.findUnique({
        where: { id: existingEntry.accountId },
      });
      if (!account || account.merchantId !== input.merchantId) {
        return null;
      }
      return { account: mapMicroCreditAccount(account), entry: existingEntry, replay: true };
    }

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.microCreditAccount.findUnique({ where: { id: input.accountId } });
      if (!account || account.merchantId !== input.merchantId) {
        return null;
      }
      if (account.balanceMsats < input.amountMsats) {
        return null;
      }
      const entry = await tx.microCreditLedgerEntry.create({
        data: {
          id: createPrefixedId('mce'),
          accountId: account.id,
          direction: 'DEBIT',
          amountMsats: input.amountMsats,
          idempotencyKey: input.idempotencyKey,
          paymentIntentId: input.paymentIntentId ?? null,
          memo: input.memo ?? null,
        },
      });
      const updated = await tx.microCreditAccount.update({
        where: { id: account.id },
        data: {
          balanceMsats: account.balanceMsats - input.amountMsats,
          totalDebitedMsats: account.totalDebitedMsats + input.amountMsats,
        },
      });
      return {
        account: mapMicroCreditAccount(updated),
        entry: mapMicroCreditEntry(entry),
        replay: false,
      };
    });
  }

  async createMicroCreditPendingTopup(input: {
    accountId: string;
    merchantId: string;
    paymentIntentId: string;
    amountMsats: bigint;
  }): Promise<MicroCreditPendingTopupRecord> {
    const created = await this.prisma.microCreditPendingTopup.create({
      data: {
        id: createPrefixedId('mct'),
        accountId: input.accountId,
        merchantId: input.merchantId,
        paymentIntentId: input.paymentIntentId,
        amountMsats: input.amountMsats,
      },
    });
    return mapPendingTopup(created);
  }

  async getMicroCreditPendingTopupByPayment(
    paymentIntentId: string,
  ): Promise<MicroCreditPendingTopupRecord | null> {
    const row = await this.prisma.microCreditPendingTopup.findUnique({
      where: { paymentIntentId },
    });
    return row ? mapPendingTopup(row) : null;
  }

  async settleMicroCreditTopupFromPayment(paymentIntentId: string): Promise<{
    account: MicroCreditAccountRecord;
    entry: MicroCreditLedgerEntryRecord | null;
    settled: boolean;
  } | null> {
    const pending = await this.getMicroCreditPendingTopupByPayment(paymentIntentId);
    if (!pending) {
      return null;
    }
    const account = await this.prisma.microCreditAccount.findUnique({
      where: { id: pending.accountId },
    });
    if (!account) {
      return null;
    }
    if (pending.credited) {
      return { account: mapMicroCreditAccount(account), entry: null, settled: false };
    }
    const payment = await this.prisma.paymentIntent.findUnique({ where: { id: paymentIntentId } });
    if (!payment || (payment.status !== 'PAID' && payment.status !== 'ACCOUNTED')) {
      return { account: mapMicroCreditAccount(account), entry: null, settled: false };
    }

    const idempotencyKey = `microcredit-topup:${paymentIntentId}`;
    const existingEntry = await this.getMicroCreditEntryByIdempotency(idempotencyKey);
    if (existingEntry) {
      await this.prisma.microCreditPendingTopup.update({
        where: { id: pending.id },
        data: { credited: true, creditedAt: existingEntry.createdAt },
      });
      return { account: mapMicroCreditAccount(account), entry: existingEntry, settled: false };
    }

    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.microCreditLedgerEntry.create({
        data: {
          id: createPrefixedId('mce'),
          accountId: account.id,
          direction: 'CREDIT',
          amountMsats: pending.amountMsats,
          idempotencyKey,
          paymentIntentId,
          memo: 'topup_settled',
        },
      });
      const updated = await tx.microCreditAccount.update({
        where: { id: account.id },
        data: {
          balanceMsats: account.balanceMsats + pending.amountMsats,
          totalCreditedMsats: account.totalCreditedMsats + pending.amountMsats,
        },
      });
      await tx.microCreditPendingTopup.update({
        where: { id: pending.id },
        data: { credited: true, creditedAt: new Date() },
      });
      return {
        account: mapMicroCreditAccount(updated),
        entry: mapMicroCreditEntry(entry),
        settled: true,
      };
    });
  }

  async createBitcoinAttempt(
    record: Omit<BitcoinAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<BitcoinAttemptRecord> {
    const created = await this.prisma.bitcoinPaymentAttempt.create({
      data: {
        id: record.id,
        paymentIntentId: record.paymentIntentId,
        merchantAddress: record.merchantAddress,
        merchantDerivationIndex: record.merchantDerivationIndex,
        merchantScriptType: record.merchantScriptType,
        feeAddress: record.feeAddress,
        feeScriptType: record.feeScriptType,
        feeDerivationIndex: record.feeDerivationIndex,
        usesMultiOutput: record.usesMultiOutput,
        feeBelowDust: record.feeBelowDust,
        dustThresholdSats: record.dustThresholdSats,
        expectedMerchantSats: record.expectedMerchantSats,
        expectedFeeSats: record.expectedFeeSats,
        txid: record.txid,
        merchantVout: record.merchantVout,
        feeVout: record.feeVout,
        merchantReceivedSats: record.merchantReceivedSats,
        feeReceivedSats: record.feeReceivedSats,
        confirmations: record.confirmations,
        requiredConfirmations: record.requiredConfirmations,
        rbfFlag: record.rbfFlag,
        blockHash: record.blockHash,
        status: record.status,
        psbtPlanJson: toInputJson(record.psbtPlanJson) ?? Prisma.JsonNull,
      },
    });
    return mapBitcoinAttempt(created);
  }

  async getBitcoinAttempt(paymentIntentId: string): Promise<BitcoinAttemptRecord | null> {
    const row = await this.prisma.bitcoinPaymentAttempt.findFirst({
      where: { paymentIntentId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapBitcoinAttempt(row) : null;
  }

  async updateBitcoinAttempt(
    paymentIntentId: string,
    patch: Partial<Omit<BitcoinAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<BitcoinAttemptRecord | null> {
    const existing = await this.prisma.bitcoinPaymentAttempt.findFirst({
      where: { paymentIntentId },
      orderBy: { createdAt: 'desc' },
    });
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.bitcoinPaymentAttempt.update({
      where: { id: existing.id },
      data: {
        ...(patch.merchantAddress !== undefined ? { merchantAddress: patch.merchantAddress } : {}),
        ...(patch.merchantDerivationIndex !== undefined
          ? { merchantDerivationIndex: patch.merchantDerivationIndex }
          : {}),
        ...(patch.merchantScriptType !== undefined
          ? { merchantScriptType: patch.merchantScriptType }
          : {}),
        ...(patch.feeAddress !== undefined ? { feeAddress: patch.feeAddress } : {}),
        ...(patch.feeScriptType !== undefined ? { feeScriptType: patch.feeScriptType } : {}),
        ...(patch.feeDerivationIndex !== undefined
          ? { feeDerivationIndex: patch.feeDerivationIndex }
          : {}),
        ...(patch.usesMultiOutput !== undefined ? { usesMultiOutput: patch.usesMultiOutput } : {}),
        ...(patch.feeBelowDust !== undefined ? { feeBelowDust: patch.feeBelowDust } : {}),
        ...(patch.dustThresholdSats !== undefined
          ? { dustThresholdSats: patch.dustThresholdSats }
          : {}),
        ...(patch.expectedMerchantSats !== undefined
          ? { expectedMerchantSats: patch.expectedMerchantSats }
          : {}),
        ...(patch.expectedFeeSats !== undefined ? { expectedFeeSats: patch.expectedFeeSats } : {}),
        ...(patch.txid !== undefined ? { txid: patch.txid } : {}),
        ...(patch.merchantVout !== undefined ? { merchantVout: patch.merchantVout } : {}),
        ...(patch.feeVout !== undefined ? { feeVout: patch.feeVout } : {}),
        ...(patch.merchantReceivedSats !== undefined
          ? { merchantReceivedSats: patch.merchantReceivedSats }
          : {}),
        ...(patch.feeReceivedSats !== undefined ? { feeReceivedSats: patch.feeReceivedSats } : {}),
        ...(patch.confirmations !== undefined ? { confirmations: patch.confirmations } : {}),
        ...(patch.requiredConfirmations !== undefined
          ? { requiredConfirmations: patch.requiredConfirmations }
          : {}),
        ...(patch.rbfFlag !== undefined ? { rbfFlag: patch.rbfFlag } : {}),
        ...(patch.blockHash !== undefined ? { blockHash: patch.blockHash } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.psbtPlanJson !== undefined
          ? { psbtPlanJson: toInputJson(patch.psbtPlanJson) ?? Prisma.JsonNull }
          : {}),
      },
    });
    return mapBitcoinAttempt(updated);
  }

  async listWatchableBitcoinAttempts(): Promise<BitcoinAttemptRecord[]> {
    const rows = await this.prisma.bitcoinPaymentAttempt.findMany({
      where: {
        txid: { not: null },
        status: { notIn: ['CONFIRMED_N', 'RBF_CONFLICT'] },
      },
    });
    return rows.map(mapBitcoinAttempt);
  }

  async createLightningAttempt(
    record: Omit<LightningAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<LightningAttemptRecord> {
    const created = await this.prisma.lightningPaymentAttempt.create({
      data: {
        id: record.id,
        paymentIntentId: record.paymentIntentId,
        paymentRequest: record.paymentRequest,
        paymentHash: record.paymentHash,
        merchantAmountSats: record.merchantAmountSats,
        merchantSettledAt: record.merchantSettledAt,
        feePaymentRequest: record.feePaymentRequest,
        feePaymentHash: record.feePaymentHash,
        feeAmountSats: record.feeAmountSats,
        feeSettledAt: record.feeSettledAt,
        merchantNodePubkey: record.merchantNodePubkey,
        feeNodePubkey: record.feeNodePubkey,
        feeMode: record.feeMode,
        status: record.status,
      },
    });
    return mapLightningAttempt(created);
  }

  async getLightningAttempt(paymentIntentId: string): Promise<LightningAttemptRecord | null> {
    const row = await this.prisma.lightningPaymentAttempt.findFirst({
      where: { paymentIntentId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapLightningAttempt(row) : null;
  }

  async updateLightningAttempt(
    paymentIntentId: string,
    patch: Partial<Omit<LightningAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<LightningAttemptRecord | null> {
    const existing = await this.prisma.lightningPaymentAttempt.findFirst({
      where: { paymentIntentId },
      orderBy: { createdAt: 'desc' },
    });
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.lightningPaymentAttempt.update({
      where: { id: existing.id },
      data: {
        ...(patch.paymentRequest !== undefined ? { paymentRequest: patch.paymentRequest } : {}),
        ...(patch.paymentHash !== undefined ? { paymentHash: patch.paymentHash } : {}),
        ...(patch.merchantAmountSats !== undefined
          ? { merchantAmountSats: patch.merchantAmountSats }
          : {}),
        ...(patch.merchantSettledAt !== undefined
          ? { merchantSettledAt: patch.merchantSettledAt }
          : {}),
        ...(patch.feePaymentRequest !== undefined
          ? { feePaymentRequest: patch.feePaymentRequest }
          : {}),
        ...(patch.feePaymentHash !== undefined ? { feePaymentHash: patch.feePaymentHash } : {}),
        ...(patch.feeAmountSats !== undefined ? { feeAmountSats: patch.feeAmountSats } : {}),
        ...(patch.feeSettledAt !== undefined ? { feeSettledAt: patch.feeSettledAt } : {}),
        ...(patch.merchantNodePubkey !== undefined
          ? { merchantNodePubkey: patch.merchantNodePubkey }
          : {}),
        ...(patch.feeNodePubkey !== undefined ? { feeNodePubkey: patch.feeNodePubkey } : {}),
        ...(patch.feeMode !== undefined ? { feeMode: patch.feeMode } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      },
    });
    return mapLightningAttempt(updated);
  }

  async listWatchableLightningAttempts(): Promise<LightningAttemptRecord[]> {
    const rows = await this.prisma.lightningPaymentAttempt.findMany({
      where: {
        status: {
          notIn: ['BOTH_SETTLED', 'MERCHANT_SETTLED_OBLIGATION', 'EXPIRED', 'FAILED', 'CANCELED'],
        },
      },
    });
    return rows.map(mapLightningAttempt);
  }

  async createWebhookEndpoint(
    record: Omit<WebhookEndpointRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookEndpointRecord> {
    const created = await this.prisma.webhookEndpoint.create({
      data: {
        id: record.id ?? createPrefixedId('wh'),
        merchantId: record.merchantId,
        url: record.url,
        secret: record.secret,
        eventTypes: record.eventTypes,
        isActive: record.isActive,
      },
    });
    return mapWebhookEndpoint(created);
  }

  async listWebhookEndpoints(merchantId: string): Promise<WebhookEndpointRecord[]> {
    const rows = await this.prisma.webhookEndpoint.findMany({ where: { merchantId } });
    return rows.map(mapWebhookEndpoint);
  }

  async getWebhookEndpoint(merchantId: string, id: string): Promise<WebhookEndpointRecord | null> {
    const row = await this.prisma.webhookEndpoint.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapWebhookEndpoint(row);
  }

  async updateWebhookEndpoint(
    merchantId: string,
    id: string,
    patch: Partial<Pick<WebhookEndpointRecord, 'url' | 'eventTypes' | 'isActive'>>,
  ): Promise<WebhookEndpointRecord | null> {
    const existing = await this.getWebhookEndpoint(merchantId, id);
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.webhookEndpoint.update({
      where: { id },
      data: patch,
    });
    return mapWebhookEndpoint(updated);
  }

  async deleteWebhookEndpoint(merchantId: string, id: string): Promise<boolean> {
    const existing = await this.getWebhookEndpoint(merchantId, id);
    if (!existing) {
      return false;
    }
    await this.prisma.webhookEndpoint.delete({ where: { id } });
    return true;
  }

  async createWebhookDelivery(
    record: Omit<WebhookDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookDeliveryRecord> {
    try {
      const created = await this.prisma.webhookDelivery.create({
        data: {
          id: record.id ?? createPrefixedId('dlv'),
          webhookEndpointId: record.webhookEndpointId,
          eventType: record.eventType,
          eventId: record.eventId,
          payload: record.payload as Prisma.InputJsonValue,
          status: record.status,
          statusCode: record.statusCode,
          attempts: record.attempts,
          nextAttemptAt: record.nextAttemptAt,
          lastError: record.lastError,
          evidenceId: record.evidenceId,
        },
      });
      return mapWebhookDelivery(created);
    } catch (error) {
      if (isUniqueViolation(error) && record.evidenceId) {
        const existing = await this.prisma.webhookDelivery.findFirst({
          where: {
            webhookEndpointId: record.webhookEndpointId,
            eventType: record.eventType,
            evidenceId: record.evidenceId,
          },
        });
        if (existing) {
          return mapWebhookDelivery(existing);
        }
      }
      throw error;
    }
  }

  async updateWebhookDelivery(
    id: string,
    patch: Partial<
      Pick<WebhookDeliveryRecord, 'status' | 'statusCode' | 'attempts' | 'nextAttemptAt' | 'lastError'>
    >,
  ): Promise<WebhookDeliveryRecord | null> {
    try {
      const updated = await this.prisma.webhookDelivery.update({
        where: { id },
        data: patch,
      });
      return mapWebhookDelivery(updated);
    } catch {
      return null;
    }
  }

  async getWebhookDelivery(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord | null> {
    const row = await this.prisma.webhookDelivery.findUnique({
      where: { id: deliveryId },
      include: { endpoint: true },
    });
    if (!row || row.endpoint.merchantId !== merchantId) {
      return null;
    }
    return mapWebhookDelivery(row);
  }

  async listWebhookDeliveries(merchantId: string): Promise<WebhookDeliveryRecord[]> {
    const rows = await this.prisma.webhookDelivery.findMany({
      where: { endpoint: { merchantId } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapWebhookDelivery);
  }

  async countPendingWebhookDeliveries(): Promise<number> {
    return this.prisma.webhookDelivery.count({
      where: { status: { in: ['PENDING', 'FAILED'] } },
    });
  }

  async getIdempotency(scope: string, key: string): Promise<IdempotencyRecord | null> {
    const row = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });
    return row ? mapIdempotency(row) : null;
  }

  async putIdempotency(
    record: Omit<IdempotencyRecord, 'id' | 'createdAt'> & { id?: string },
  ): Promise<IdempotencyRecord> {
    const existing = await this.getIdempotency(record.scope, record.key);
    if (existing) {
      return existing;
    }
    try {
      const created = await this.prisma.idempotencyRecord.create({
        data: {
          id: record.id ?? createPrefixedId('idem'),
          scope: record.scope,
          key: record.key,
          requestHash: record.requestHash,
          responseJson: record.responseJson as Prisma.InputJsonValue,
          statusCode: record.statusCode,
          expiresAt: record.expiresAt,
        },
      });
      return mapIdempotency(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await this.getIdempotency(record.scope, record.key);
        if (raced) {
          return raced;
        }
      }
      throw error;
    }
  }

  async runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
    await this.prisma.$executeRaw`SELECT pg_advisory_lock(hashtext(${key}))`;
    try {
      return await fn();
    } finally {
      await this.prisma.$executeRaw`SELECT pg_advisory_unlock(hashtext(${key}))`;
    }
  }

  async listLedgerEntries(
    merchantId: string,
    options: { cursor?: string; limit: number; apiKeyId?: string },
  ): Promise<{ items: LedgerJournalRecord[]; nextCursor: string | null }> {
    const rows = await this.prisma.ledgerJournalEntry.findMany({
      where: {
        OR: [{ merchantId }, { paymentIntent: { merchantId } }],
        ...(options.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
      include: {
        paymentIntent: { select: { merchantId: true } },
        lines: { include: { account: { select: { code: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const mapped = await Promise.all(rows.map((row) => this.mapJournal(row)));
    return paginateById(mapped, options);
  }

  async listLedgerEntriesForPayment(paymentIntentId: string): Promise<LedgerJournalRecord[]> {
    const rows = await this.prisma.ledgerJournalEntry.findMany({
      where: { paymentIntentId },
      include: {
        paymentIntent: { select: { merchantId: true } },
        lines: { include: { account: { select: { code: true } } } },
      },
    });
    return Promise.all(rows.map((row) => this.mapJournal(row)));
  }

  async appendLedgerJournal(
    record: Omit<
      LedgerJournalRecord,
      'id' | 'createdAt' | 'apiKeyId' | 'apiKeyLabel' | 'apiKeyBusinessName'
    > & {
      id?: string;
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ): Promise<LedgerJournalRecord> {
    let apiKeyId = record.apiKeyId ?? null;
    let apiKeyLabel = record.apiKeyLabel ?? null;
    let apiKeyBusinessName = record.apiKeyBusinessName ?? null;
    if (record.paymentIntentId && apiKeyId === null && record.apiKeyId === undefined) {
      const payment = await this.prisma.paymentIntent.findUnique({
        where: { id: record.paymentIntentId },
      });
      if (payment) {
        apiKeyId = payment.apiKeyId;
        apiKeyLabel = payment.apiKeyLabel;
        apiKeyBusinessName = payment.apiKeyBusinessName;
      }
    }

    const lineCreates = [];
    for (const line of record.lines) {
      const accountId = await this.ensureLedgerAccount(line.accountCode, record.merchantId);
      lineCreates.push({
        id: createPrefixedId('lln'),
        accountId,
        direction: line.direction,
        amountSats: line.amountSats,
        memo: line.memo,
      });
    }

    const created = await this.prisma.ledgerJournalEntry.create({
      data: {
        id: record.id ?? createPrefixedId('lje'),
        merchantId: record.merchantId,
        idempotencyKey: record.idempotencyKey,
        paymentIntentId: record.paymentIntentId,
        journalCode: record.journalCode,
        description: record.description,
        apiKeyId,
        apiKeyLabel,
        apiKeyBusinessName,
        lines: { create: lineCreates },
      },
      include: {
        paymentIntent: { select: { merchantId: true } },
        lines: { include: { account: { select: { code: true } } } },
      },
    });
    return this.mapJournal(created);
  }

  async listExpirablePayments(now: Date): Promise<PaymentIntentRecord[]> {
    const rows = await this.prisma.paymentIntent.findMany({
      where: {
        status: { in: OPEN_FOR_EXPIRY },
        expiresAt: { lte: now },
      },
      include: PAYMENT_ATTEMPT_INCLUDE,
    });
    return rows.map(mapPaymentIntent);
  }

  async listSettledPaymentsForReconciliation(
    merchantId: string | null,
  ): Promise<PaymentIntentRecord[]> {
    const rows = await this.prisma.paymentIntent.findMany({
      where: {
        status: { in: ['PAID', 'ACCOUNTED'] },
        ...(merchantId ? { merchantId } : {}),
      },
      include: PAYMENT_ATTEMPT_INCLUDE,
    });
    return rows.map(mapPaymentIntent);
  }

  async enqueueOutboxEvent(input: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    availableAt?: Date;
  }): Promise<EnqueueOutboxStoreResult> {
    const existing = await this.prisma.outboxEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { status: 'duplicate', event: mapOutbox(existing) };
    }
    try {
      const created = await this.prisma.outboxEvent.create({
        data: {
          id: createPrefixedId('obx'),
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          payload: input.payload as Prisma.InputJsonValue,
          idempotencyKey: input.idempotencyKey,
          availableAt: input.availableAt ?? new Date(),
        },
      });
      return { status: 'enqueued', event: mapOutbox(created) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await this.prisma.outboxEvent.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (raced) {
          return { status: 'duplicate', event: mapOutbox(raced) };
        }
      }
      throw error;
    }
  }

  async claimPendingOutboxEvents(
    limit = 50,
    now: Date = new Date(),
  ): Promise<OutboxEventStoreRecord[]> {
    const rows = await this.prisma.outboxEvent.findMany({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        availableAt: { lte: now },
      },
      orderBy: { availableAt: 'asc' },
      take: limit,
    });
    return rows.map(mapOutbox);
  }

  async updateOutboxEvent(
    id: string,
    patch: Partial<
      Pick<OutboxEventStoreRecord, 'status' | 'attempts' | 'availableAt' | 'publishedAt' | 'lastError'>
    >,
  ): Promise<OutboxEventStoreRecord | null> {
    try {
      const updated = await this.prisma.outboxEvent.update({
        where: { id },
        data: patch,
      });
      return mapOutbox(updated);
    } catch {
      return null;
    }
  }

  async getOutboxEvent(id: string): Promise<OutboxEventStoreRecord | null> {
    const row = await this.prisma.outboxEvent.findUnique({ where: { id } });
    return row ? mapOutbox(row) : null;
  }

  async createReconciliationRun(
    record: Omit<ReconciliationRunRecord, 'summary'> & {
      summary: ReconciliationSummary | null;
    },
  ): Promise<ReconciliationRunRecord> {
    const created = await this.prisma.reconciliationRun.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        status: record.status,
        startedAt: record.startedAt,
        finishedAt: record.finishedAt,
        summary: record.summary
          ? (record.summary as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
    return mapReconciliationRun(created);
  }

  async updateReconciliationRun(
    id: string,
    patch: Partial<Pick<ReconciliationRunRecord, 'status' | 'finishedAt' | 'summary'>>,
  ): Promise<ReconciliationRunRecord | null> {
    try {
      const updated = await this.prisma.reconciliationRun.update({
        where: { id },
        data: {
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt } : {}),
          ...(patch.summary !== undefined
            ? {
                summary: patch.summary
                  ? (patch.summary as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
        },
      });
      return mapReconciliationRun(updated);
    } catch {
      return null;
    }
  }

  async getReconciliationRun(id: string): Promise<ReconciliationRunRecord | null> {
    const row = await this.prisma.reconciliationRun.findUnique({ where: { id } });
    return row ? mapReconciliationRun(row) : null;
  }

  async listReconciliationRuns(merchantId: string): Promise<ReconciliationRunRecord[]> {
    const rows = await this.prisma.reconciliationRun.findMany({
      where: { merchantId },
      orderBy: { startedAt: 'desc' },
    });
    return rows.map(mapReconciliationRun);
  }

  async createReconciliationDiscrepancy(
    record: ReconciliationDiscrepancyRecord,
  ): Promise<ReconciliationDiscrepancyRecord> {
    const created = await this.prisma.reconciliationDiscrepancy.create({
      data: {
        id: record.id,
        runId: record.runId,
        paymentIntentId: record.paymentIntentId,
        kind: record.kind,
        expectedJson: record.expectedJson
          ? (record.expectedJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        observedJson: record.observedJson
          ? (record.observedJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        status: record.status,
        notes: record.notes,
        createdAt: record.createdAt,
        resolvedAt: record.resolvedAt,
      },
    });
    return mapDiscrepancy(created);
  }

  async listReconciliationDiscrepancies(runId: string): Promise<ReconciliationDiscrepancyRecord[]> {
    const rows = await this.prisma.reconciliationDiscrepancy.findMany({ where: { runId } });
    return rows.map(mapDiscrepancy);
  }

  async createBillingPlan(
    record: Omit<BillingPlanRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<BillingPlanRecord> {
    const created = await this.prisma.billingPlan.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        name: record.name,
        description: record.description,
        kind: record.kind,
        interval: record.interval,
        amountMinor: record.amountMinor,
        currency: record.currency,
        defaultFxPolicy: record.defaultFxPolicy,
        gracePeriodDays: record.gracePeriodDays,
        active: record.active,
        metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
      },
    });
    return mapBillingPlan(created);
  }

  async getBillingPlan(merchantId: string, id: string): Promise<BillingPlanRecord | null> {
    const row = await this.prisma.billingPlan.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapBillingPlan(row);
  }

  async listBillingPlans(
    merchantId: string,
    options?: { activeOnly?: boolean },
  ): Promise<BillingPlanRecord[]> {
    const rows = await this.prisma.billingPlan.findMany({
      where: {
        merchantId,
        ...(options?.activeOnly ? { active: true } : {}),
      },
    });
    return rows.map(mapBillingPlan);
  }

  async updateBillingPlan(
    merchantId: string,
    id: string,
    patch: Partial<
      Omit<
        BillingPlanRecord,
        'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'kind' | 'amountMinor' | 'currency'
      >
    >,
  ): Promise<BillingPlanRecord | null> {
    const existing = await this.getBillingPlan(merchantId, id);
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.billingPlan.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.interval !== undefined ? { interval: patch.interval } : {}),
        ...(patch.defaultFxPolicy !== undefined ? { defaultFxPolicy: patch.defaultFxPolicy } : {}),
        ...(patch.gracePeriodDays !== undefined ? { gracePeriodDays: patch.gracePeriodDays } : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
        ...(patch.metadata !== undefined
          ? { metadata: toInputJson(patch.metadata) ?? Prisma.JsonNull }
          : {}),
      },
    });
    return mapBillingPlan(updated);
  }

  async deleteBillingPlan(merchantId: string, id: string): Promise<boolean> {
    const existing = await this.getBillingPlan(merchantId, id);
    if (!existing) {
      return false;
    }
    await this.updateBillingPlan(merchantId, id, { active: false });
    return true;
  }

  async createMandate(
    record: Omit<PaymentMandateRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<PaymentMandateRecord> {
    const created = await this.prisma.paymentMandate.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        customerRef: record.customerRef,
        nwcSecretRef: record.nwcSecretRef,
        nwcPubkeyHint: record.nwcPubkeyHint,
        maxAmountMsat: record.maxAmountMsat,
        period: record.period,
        spentMsatInPeriod: record.spentMsatInPeriod,
        periodStartedAt: record.periodStartedAt,
        status: record.status,
        expiresAt: record.expiresAt,
        metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
      },
    });
    return mapMandate(created);
  }

  async getMandate(merchantId: string, id: string): Promise<PaymentMandateRecord | null> {
    const row = await this.prisma.paymentMandate.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapMandate(row);
  }

  async listMandates(merchantId: string): Promise<PaymentMandateRecord[]> {
    const rows = await this.prisma.paymentMandate.findMany({ where: { merchantId } });
    return rows.map(mapMandate);
  }

  async updateMandate(
    merchantId: string,
    id: string,
    patch: Partial<
      Omit<PaymentMandateRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'nwcSecretRef'>
    >,
  ): Promise<PaymentMandateRecord | null> {
    const existing = await this.getMandate(merchantId, id);
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.paymentMandate.update({
      where: { id },
      data: {
        ...(patch.customerRef !== undefined ? { customerRef: patch.customerRef } : {}),
        ...(patch.nwcPubkeyHint !== undefined ? { nwcPubkeyHint: patch.nwcPubkeyHint } : {}),
        ...(patch.maxAmountMsat !== undefined ? { maxAmountMsat: patch.maxAmountMsat } : {}),
        ...(patch.period !== undefined ? { period: patch.period } : {}),
        ...(patch.spentMsatInPeriod !== undefined
          ? { spentMsatInPeriod: patch.spentMsatInPeriod }
          : {}),
        ...(patch.periodStartedAt !== undefined ? { periodStartedAt: patch.periodStartedAt } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
        ...(patch.metadata !== undefined
          ? { metadata: toInputJson(patch.metadata) ?? Prisma.JsonNull }
          : {}),
      },
    });
    return mapMandate(updated);
  }

  async createSubscription(
    record: Omit<
      SubscriptionRecord,
      'createdAt' | 'updatedAt' | 'apiKeyId' | 'apiKeyLabel' | 'apiKeyBusinessName'
    > & {
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ): Promise<SubscriptionRecord> {
    const created = await this.prisma.subscription.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        planId: record.planId,
        customerRef: record.customerRef,
        mandateId: record.mandateId,
        status: record.status,
        currentPeriodStart: record.currentPeriodStart,
        currentPeriodEnd: record.currentPeriodEnd,
        nextBillingAt: record.nextBillingAt,
        dunningAttemptCount: record.dunningAttemptCount,
        graceEndsAt: record.graceEndsAt,
        cancelledAt: record.cancelledAt,
        metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
        apiKeyId: record.apiKeyId ?? null,
        apiKeyLabel: record.apiKeyLabel ?? null,
        apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      },
    });
    return mapSubscription(created);
  }

  async getSubscription(merchantId: string, id: string): Promise<SubscriptionRecord | null> {
    const row = await this.prisma.subscription.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapSubscription(row);
  }

  async getSubscriptionById(id: string): Promise<SubscriptionRecord | null> {
    const row = await this.prisma.subscription.findUnique({ where: { id } });
    return row ? mapSubscription(row) : null;
  }

  async listSubscriptions(
    merchantId: string,
    options?: { status?: SubscriptionStatus; apiKeyId?: string },
  ): Promise<SubscriptionRecord[]> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        merchantId,
        ...(options?.status ? { status: options.status } : {}),
        ...(options?.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
    });
    return rows.map(mapSubscription);
  }

  async updateSubscription(
    merchantId: string,
    id: string,
    patch: Partial<Omit<SubscriptionRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<SubscriptionRecord | null> {
    const existing = await this.getSubscription(merchantId, id);
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.subscription.update({
      where: { id },
      data: {
        ...(patch.planId !== undefined ? { planId: patch.planId } : {}),
        ...(patch.customerRef !== undefined ? { customerRef: patch.customerRef } : {}),
        ...(patch.mandateId !== undefined ? { mandateId: patch.mandateId } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.currentPeriodStart !== undefined
          ? { currentPeriodStart: patch.currentPeriodStart }
          : {}),
        ...(patch.currentPeriodEnd !== undefined ? { currentPeriodEnd: patch.currentPeriodEnd } : {}),
        ...(patch.nextBillingAt !== undefined ? { nextBillingAt: patch.nextBillingAt } : {}),
        ...(patch.dunningAttemptCount !== undefined
          ? { dunningAttemptCount: patch.dunningAttemptCount }
          : {}),
        ...(patch.graceEndsAt !== undefined ? { graceEndsAt: patch.graceEndsAt } : {}),
        ...(patch.cancelledAt !== undefined ? { cancelledAt: patch.cancelledAt } : {}),
        ...(patch.metadata !== undefined
          ? { metadata: toInputJson(patch.metadata) ?? Prisma.JsonNull }
          : {}),
        ...(patch.apiKeyId !== undefined ? { apiKeyId: patch.apiKeyId } : {}),
        ...(patch.apiKeyLabel !== undefined ? { apiKeyLabel: patch.apiKeyLabel } : {}),
        ...(patch.apiKeyBusinessName !== undefined
          ? { apiKeyBusinessName: patch.apiKeyBusinessName }
          : {}),
      },
    });
    return mapSubscription(updated);
  }

  async listSubscriptionsDueForBilling(now: Date): Promise<SubscriptionRecord[]> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'TRIALING'] },
        nextBillingAt: { lte: now },
      },
    });
    return rows.map(mapSubscription);
  }

  async listSubscriptionsInDunning(now: Date): Promise<SubscriptionRecord[]> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        status: 'PAST_DUE',
        graceEndsAt: { gte: now },
      },
    });
    return rows.map(mapSubscription);
  }

  async createSubscriptionCycle(
    record: Omit<SubscriptionCycleRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<SubscriptionCycleRecord> {
    const created = await this.prisma.subscriptionCycle.create({
      data: {
        id: record.id,
        subscriptionId: record.subscriptionId,
        periodStart: record.periodStart,
        periodEnd: record.periodEnd,
        paymentIntentId: record.paymentIntentId,
        amountMinor: record.amountMinor,
        currency: record.currency,
        paidAt: record.paidAt,
        nwcAttempted: record.nwcAttempted,
        nwcSucceeded: record.nwcSucceeded,
        invoiceFallback: record.invoiceFallback,
      },
    });
    return mapCycle(created);
  }

  async updateSubscriptionCycle(
    id: string,
    patch: Partial<Omit<SubscriptionCycleRecord, 'id' | 'subscriptionId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<SubscriptionCycleRecord | null> {
    try {
      const updated = await this.prisma.subscriptionCycle.update({
        where: { id },
        data: patch,
      });
      return mapCycle(updated);
    } catch {
      return null;
    }
  }

  async listSubscriptionCycles(subscriptionId: string): Promise<SubscriptionCycleRecord[]> {
    const rows = await this.prisma.subscriptionCycle.findMany({
      where: { subscriptionId },
      orderBy: { periodStart: 'asc' },
    });
    return rows.map(mapCycle);
  }

  async createInstallmentPlan(
    record: Omit<
      InstallmentPlanRecord,
      'createdAt' | 'updatedAt' | 'apiKeyId' | 'apiKeyLabel' | 'apiKeyBusinessName'
    > & {
      apiKeyId?: string | null;
      apiKeyLabel?: string | null;
      apiKeyBusinessName?: string | null;
    },
  ): Promise<InstallmentPlanRecord> {
    const created = await this.prisma.installmentPlan.create({
      data: {
        id: record.id,
        merchantId: record.merchantId,
        planId: record.planId,
        customerRef: record.customerRef,
        status: record.status,
        targetAmountMinor: record.targetAmountMinor,
        currency: record.currency,
        fxPolicy: record.fxPolicy,
        targetMsat: record.targetMsat,
        paidMsat: record.paidMsat,
        paidMinor: record.paidMinor,
        overpaidMsat: record.overpaidMsat,
        feeMsatAccrued: record.feeMsatAccrued,
        feeBps: record.feeBps,
        expiresAt: record.expiresAt,
        version: record.version,
        idempotencyKey: record.idempotencyKey,
        metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
        apiKeyId: record.apiKeyId ?? null,
        apiKeyLabel: record.apiKeyLabel ?? null,
        apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      },
    });
    return mapInstallmentPlan(created);
  }

  async getInstallmentPlan(merchantId: string, id: string): Promise<InstallmentPlanRecord | null> {
    const row = await this.prisma.installmentPlan.findUnique({ where: { id } });
    if (!row || row.merchantId !== merchantId) {
      return null;
    }
    return mapInstallmentPlan(row);
  }

  async getInstallmentPlanById(id: string): Promise<InstallmentPlanRecord | null> {
    const row = await this.prisma.installmentPlan.findUnique({ where: { id } });
    return row ? mapInstallmentPlan(row) : null;
  }

  async getInstallmentPlanByIdempotency(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<InstallmentPlanRecord | null> {
    const row = await this.prisma.installmentPlan.findUnique({
      where: { merchantId_idempotencyKey: { merchantId, idempotencyKey } },
    });
    return row ? mapInstallmentPlan(row) : null;
  }

  async listInstallmentPlans(
    merchantId: string,
    options?: { status?: InstallmentPlanStatus; apiKeyId?: string },
  ): Promise<InstallmentPlanRecord[]> {
    const rows = await this.prisma.installmentPlan.findMany({
      where: {
        merchantId,
        ...(options?.status ? { status: options.status } : {}),
        ...(options?.apiKeyId ? { apiKeyId: options.apiKeyId } : {}),
      },
    });
    return rows.map(mapInstallmentPlan);
  }

  async updateInstallmentPlan(
    merchantId: string,
    id: string,
    patch: Partial<
      Omit<InstallmentPlanRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'>
    >,
    expectedVersion?: number,
  ): Promise<InstallmentPlanRecord | null> {
    const existing = await this.getInstallmentPlan(merchantId, id);
    if (!existing) {
      return null;
    }
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      return null;
    }
    const updated = await this.prisma.installmentPlan.update({
      where: { id },
      data: {
        ...(patch.planId !== undefined ? { planId: patch.planId } : {}),
        ...(patch.customerRef !== undefined ? { customerRef: patch.customerRef } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.targetAmountMinor !== undefined
          ? { targetAmountMinor: patch.targetAmountMinor }
          : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.fxPolicy !== undefined ? { fxPolicy: patch.fxPolicy } : {}),
        ...(patch.targetMsat !== undefined ? { targetMsat: patch.targetMsat } : {}),
        ...(patch.paidMsat !== undefined ? { paidMsat: patch.paidMsat } : {}),
        ...(patch.paidMinor !== undefined ? { paidMinor: patch.paidMinor } : {}),
        ...(patch.overpaidMsat !== undefined ? { overpaidMsat: patch.overpaidMsat } : {}),
        ...(patch.feeMsatAccrued !== undefined ? { feeMsatAccrued: patch.feeMsatAccrued } : {}),
        ...(patch.feeBps !== undefined ? { feeBps: patch.feeBps } : {}),
        ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
        ...(patch.metadata !== undefined
          ? { metadata: toInputJson(patch.metadata) ?? Prisma.JsonNull }
          : {}),
        ...(patch.apiKeyId !== undefined ? { apiKeyId: patch.apiKeyId } : {}),
        ...(patch.apiKeyLabel !== undefined ? { apiKeyLabel: patch.apiKeyLabel } : {}),
        ...(patch.apiKeyBusinessName !== undefined
          ? { apiKeyBusinessName: patch.apiKeyBusinessName }
          : {}),
        version: patch.version !== undefined ? patch.version : existing.version + 1,
      },
    });
    return mapInstallmentPlan(updated);
  }

  async listExpirableInstallmentPlans(now: Date): Promise<InstallmentPlanRecord[]> {
    const rows = await this.prisma.installmentPlan.findMany({
      where: {
        status: { in: ['OPEN', 'PARTIALLY_PAID'] },
        expiresAt: { lte: now },
      },
    });
    return rows.map(mapInstallmentPlan);
  }

  async createInstallmentPayment(
    record: Omit<InstallmentPaymentRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<InstallmentPaymentRecord> {
    const created = await this.prisma.installmentPayment.create({
      data: {
        id: record.id,
        installmentPlanId: record.installmentPlanId,
        paymentIntentId: record.paymentIntentId,
        amountMinor: record.amountMinor,
        amountMsat: record.amountMsat,
        feeMsat: record.feeMsat,
        settled: record.settled,
        settledAt: record.settledAt,
        idempotencyKey: record.idempotencyKey,
        metadata: toInputJson(record.metadata) ?? Prisma.JsonNull,
      },
    });
    return mapInstallmentPayment(created);
  }

  async getInstallmentPayment(
    merchantId: string,
    id: string,
  ): Promise<InstallmentPaymentRecord | null> {
    const row = await this.prisma.installmentPayment.findUnique({
      where: { id },
      include: { installmentPlan: true },
    });
    if (!row || row.installmentPlan.merchantId !== merchantId) {
      return null;
    }
    return mapInstallmentPayment(row);
  }

  async getInstallmentPaymentByIdempotency(
    idempotencyKey: string,
  ): Promise<InstallmentPaymentRecord | null> {
    const row = await this.prisma.installmentPayment.findUnique({ where: { idempotencyKey } });
    return row ? mapInstallmentPayment(row) : null;
  }

  async listInstallmentPayments(installmentPlanId: string): Promise<InstallmentPaymentRecord[]> {
    const rows = await this.prisma.installmentPayment.findMany({
      where: { installmentPlanId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapInstallmentPayment);
  }

  async updateInstallmentPayment(
    id: string,
    patch: Partial<
      Omit<
        InstallmentPaymentRecord,
        'id' | 'installmentPlanId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'
      >
    >,
  ): Promise<InstallmentPaymentRecord | null> {
    try {
      const updated = await this.prisma.installmentPayment.update({
        where: { id },
        data: {
          ...(patch.paymentIntentId !== undefined ? { paymentIntentId: patch.paymentIntentId } : {}),
          ...(patch.amountMinor !== undefined ? { amountMinor: patch.amountMinor } : {}),
          ...(patch.amountMsat !== undefined ? { amountMsat: patch.amountMsat } : {}),
          ...(patch.feeMsat !== undefined ? { feeMsat: patch.feeMsat } : {}),
          ...(patch.settled !== undefined ? { settled: patch.settled } : {}),
          ...(patch.settledAt !== undefined ? { settledAt: patch.settledAt } : {}),
          ...(patch.metadata !== undefined
            ? { metadata: toInputJson(patch.metadata) ?? Prisma.JsonNull }
            : {}),
        },
      });
      return mapInstallmentPayment(updated);
    } catch {
      return null;
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
