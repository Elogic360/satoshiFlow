import { metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import type {
  ReconciliationDiscrepancyRecord,
  ReconciliationRunRecord,
  ReconciliationSummary,
} from '@satoshiflow/database';
import type { MerchantUserRole } from '@satoshiflow/validation';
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
import type {
  InstallmentPlanStatus,
  PaymentStatus,
  SubscriptionStatus,
} from '@satoshiflow/contracts';

const OPEN_FOR_EXPIRY: ReadonlySet<PaymentStatus> = new Set([
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'UNDERPAID',
  'REPLACED',
]);

export class MemoryStore implements AppStore {
  readonly merchants = new Map<string, MerchantRecord>();
  readonly users = new Map<string, MerchantUserRecord>();
  readonly usersByEmail = new Map<string, string>();
  readonly apiKeys = new Map<string, ApiKeyRecord>();
  readonly apiKeysByPrefix = new Map<string, string>();
  readonly wallets = new Map<string, WalletConfigRecord>();
  readonly payments = new Map<string, PaymentIntentRecord>();
  readonly feeObligations = new Map<string, FeeObligationRecord>();
  readonly bitcoinAttempts = new Map<string, BitcoinAttemptRecord>();
  readonly lightningAttempts = new Map<string, LightningAttemptRecord>();
  readonly webhooks = new Map<string, WebhookEndpointRecord>();
  readonly deliveries = new Map<string, WebhookDeliveryRecord>();
  private readonly exclusiveTails = new Map<string, Promise<void>>();
  readonly idempotency = new Map<string, IdempotencyRecord>();
  readonly ledger = new Map<string, LedgerJournalRecord>();
  readonly outbox = new Map<string, OutboxEventStoreRecord>();
  readonly outboxByIdempotency = new Map<string, string>();
  readonly reconciliationRuns = new Map<string, ReconciliationRunRecord>();
  readonly reconciliationDiscrepancies = new Map<string, ReconciliationDiscrepancyRecord>();
  readonly microCreditAccounts = new Map<string, MicroCreditAccountRecord>();
  readonly microCreditAccountsByMerchantRef = new Map<string, string>();
  readonly microCreditEntries = new Map<string, MicroCreditLedgerEntryRecord>();
  readonly microCreditEntriesByIdempotency = new Map<string, string>();
  readonly microCreditPendingTopups = new Map<string, MicroCreditPendingTopupRecord>();
  readonly microCreditPendingTopupsByPayment = new Map<string, string>();
  readonly billingPlans = new Map<string, BillingPlanRecord>();
  readonly mandates = new Map<string, PaymentMandateRecord>();
  readonly subscriptions = new Map<string, SubscriptionRecord>();
  readonly subscriptionCycles = new Map<string, SubscriptionCycleRecord>();
  readonly installmentPlans = new Map<string, InstallmentPlanRecord>();
  readonly installmentPayments = new Map<string, InstallmentPaymentRecord>();
  readonly installmentPaymentsByIdempotency = new Map<string, string>();

  async createMerchant(input: {
    name: string;
    slug: string;
    email: string;
    passwordHash: string;
    role?: MerchantUserRole;
  }): Promise<{ merchant: MerchantRecord; user: MerchantUserRecord }> {
    if ([...this.merchants.values()].some((m) => m.slug === input.slug)) {
      throw Object.assign(new Error('Merchant slug already exists'), { code: 'CONFLICT' });
    }
    if (this.usersByEmail.has(input.email.toLowerCase())) {
      throw Object.assign(new Error('Email already registered'), { code: 'CONFLICT' });
    }

    const now = new Date();
    const merchant: MerchantRecord = {
      id: createPrefixedId('mer'),
      name: input.name,
      slug: input.slug,
      createdAt: now,
      updatedAt: now,
    };
    const user: MerchantUserRecord = {
      id: createPrefixedId('usr'),
      merchantId: merchant.id,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      role: input.role ?? 'OWNER',
      createdAt: now,
      updatedAt: now,
    };
    this.merchants.set(merchant.id, merchant);
    this.users.set(user.id, user);
    this.usersByEmail.set(user.email, user.id);
    return { merchant, user };
  }

  async findUserByEmail(email: string): Promise<MerchantUserRecord | null> {
    const id = this.usersByEmail.get(email.toLowerCase());
    return id ? (this.users.get(id) ?? null) : null;
  }

  async findUserById(id: string): Promise<MerchantUserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async findMerchantById(id: string): Promise<MerchantRecord | null> {
    return this.merchants.get(id) ?? null;
  }

  async findMerchantBySlug(slug: string): Promise<MerchantRecord | null> {
    return [...this.merchants.values()].find((m) => m.slug === slug) ?? null;
  }

  async createUser(input: {
    merchantId: string;
    email: string;
    passwordHash: string;
    role: MerchantUserRole;
  }): Promise<MerchantUserRecord> {
    if (!this.merchants.has(input.merchantId)) {
      throw Object.assign(new Error('Merchant not found'), { code: 'NOT_FOUND' });
    }
    if (this.usersByEmail.has(input.email.toLowerCase())) {
      throw Object.assign(new Error('Email already registered'), { code: 'CONFLICT' });
    }
    const now = new Date();
    const user: MerchantUserRecord = {
      id: createPrefixedId('usr'),
      merchantId: input.merchantId,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(user.email, user.id);
    return user;
  }

  async createApiKey(
    record: Omit<ApiKeyRecord, 'id' | 'createdAt' | 'lastUsedAt' | 'revokedAt' | 'label' | 'businessName'> & {
      id?: string;
      label?: string | null;
      businessName?: string | null;
    },
  ): Promise<ApiKeyRecord> {
    const created: ApiKeyRecord = {
      id: record.id ?? createPrefixedId('key'),
      merchantId: record.merchantId,
      keyHash: record.keyHash,
      prefix: record.prefix,
      label: record.label ?? null,
      businessName: record.businessName ?? null,
      scopes: record.scopes,
      isLive: record.isLive,
      revokedAt: null,
      lastUsedAt: null,
      expiresAt: record.expiresAt,
      createdAt: new Date(),
    };
    this.apiKeys.set(created.id, created);
    this.apiKeysByPrefix.set(created.prefix, created.id);
    return created;
  }

  async listApiKeys(merchantId: string): Promise<ApiKeyRecord[]> {
    return [...this.apiKeys.values()]
      .filter((k) => k.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async findApiKeyByPrefix(prefix: string): Promise<ApiKeyRecord | null> {
    const id = this.apiKeysByPrefix.get(prefix);
    return id ? (this.apiKeys.get(id) ?? null) : null;
  }

  async findApiKeyById(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord | null> {
    const key = this.apiKeys.get(apiKeyId);
    if (!key || key.merchantId !== merchantId) {
      return null;
    }
    return key;
  }

  async revokeApiKey(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord | null> {
    const key = this.apiKeys.get(apiKeyId);
    if (!key || key.merchantId !== merchantId) {
      return null;
    }
    const updated: ApiKeyRecord = { ...key, revokedAt: new Date() };
    this.apiKeys.set(apiKeyId, updated);
    return updated;
  }

  async touchApiKey(apiKeyId: string): Promise<void> {
    const key = this.apiKeys.get(apiKeyId);
    if (key) {
      this.apiKeys.set(apiKeyId, { ...key, lastUsedAt: new Date() });
    }
  }

  async upsertWalletConfig(
    merchantId: string,
    patch: Partial<Omit<WalletConfigRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<WalletConfigRecord> {
    const existing = this.wallets.get(merchantId);
    const now = new Date();
    if (existing) {
      const updated: WalletConfigRecord = {
        ...existing,
        ...patch,
        updatedAt: now,
      };
      this.wallets.set(merchantId, updated);
      return updated;
    }
    const created: WalletConfigRecord = {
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
      createdAt: now,
      updatedAt: now,
    };
    this.wallets.set(merchantId, created);
    return created;
  }

  async getWalletConfig(merchantId: string): Promise<WalletConfigRecord | null> {
    return this.wallets.get(merchantId) ?? null;
  }

  async allocateDerivationIndex(merchantId: string): Promise<number> {
    const wallet = this.wallets.get(merchantId);
    if (!wallet) {
      await this.upsertWalletConfig(merchantId, { derivationIndex: 1 });
      return 0;
    }
    const index = wallet.derivationIndex;
    this.wallets.set(merchantId, {
      ...wallet,
      derivationIndex: index + 1,
      updatedAt: new Date(),
    });
    return index;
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
    const now = new Date();
    const created: PaymentIntentRecord = {
      ...record,
      feeMsats: record.feeMsats ?? null,
      requiredConfirmations: record.requiredConfirmations ?? 1,
      apiKeyId: record.apiKeyId ?? null,
      apiKeyLabel: record.apiKeyLabel ?? null,
      apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(created.id, created);
    return created;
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
    // PaymentIntent MUST be persisted before FeeObligation (FK order).
    let created = await this.createPayment(payment);
    if (!feeObligation) {
      return { payment: created, feeObligation: null };
    }
    const obligation = await this.createFeeObligation({
      ...feeObligation,
      paymentIntentId: created.id,
    });
    created =
      (await this.patchPayment(created.merchantId, created.id, {
        feeObligationId: obligation.id,
        feePaymentStatus: 'FEE_OBLIGATION_RECORDED',
      })) ?? created;
    return { payment: created, feeObligation: obligation };
  }

  async getPayment(merchantId: string, paymentId: string): Promise<PaymentIntentRecord | null> {
    const payment = this.payments.get(paymentId);
    if (!payment || payment.merchantId !== merchantId) {
      return null;
    }
    return payment;
  }

  async getPaymentById(paymentId: string): Promise<PaymentIntentRecord | null> {
    return this.payments.get(paymentId) ?? null;
  }

  async getPaymentByIdempotency(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<PaymentIntentRecord | null> {
    return (
      [...this.payments.values()].find(
        (p) => p.merchantId === merchantId && p.idempotencyKey === idempotencyKey,
      ) ?? null
    );
  }

  async listPayments(
    merchantId: string,
    options: { cursor?: string; limit: number; status?: PaymentStatus; apiKeyId?: string },
  ): Promise<{ items: PaymentIntentRecord[]; nextCursor: string | null }> {
    let items = [...this.payments.values()]
      .filter((p) => p.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (options.status) {
      items = items.filter((p) => p.status === options.status);
    }
    if (options.apiKeyId) {
      items = items.filter((p) => p.apiKeyId === options.apiKeyId);
    }
    if (options.cursor) {
      const idx = items.findIndex((p) => p.id === options.cursor);
      items = idx >= 0 ? items.slice(idx + 1) : items;
    }
    const page = items.slice(0, options.limit);
    const nextCursor = items.length > options.limit ? (page[page.length - 1]?.id ?? null) : null;
    return { items: page, nextCursor };
  }

  async updatePaymentStatus(
    merchantId: string,
    paymentId: string,
    status: PaymentStatus,
  ): Promise<PaymentIntentRecord | null> {
    const payment = await this.getPayment(merchantId, paymentId);
    if (!payment) {
      return null;
    }
    const updated: PaymentIntentRecord = {
      ...payment,
      status,
      settlementStatus: status,
      updatedAt: new Date(),
    };
    this.payments.set(paymentId, updated);
    if (status === 'PAID' || status === 'ACCOUNTED') {
      await this.settleMicroCreditTopupFromPayment(paymentId);
    }
    return updated;
  }

  async patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<
      Omit<PaymentIntentRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'>
    >,
  ): Promise<PaymentIntentRecord | null> {
    const payment = await this.getPayment(merchantId, paymentId);
    if (!payment) {
      return null;
    }
    const updated: PaymentIntentRecord = {
      ...payment,
      ...patch,
      updatedAt: new Date(),
    };
    this.payments.set(paymentId, updated);
    const nextStatus = updated.status;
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
    const now = new Date();
    const created: FeeObligationRecord = {
      ...record,
      feeMsats: record.feeMsats ?? null,
      settlementPaymentHash: record.settlementPaymentHash ?? null,
      apiKeyId: record.apiKeyId ?? null,
      apiKeyLabel: record.apiKeyLabel ?? null,
      apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.feeObligations.set(created.id, created);
    return created;
  }

  async getFeeObligation(merchantId: string, id: string): Promise<FeeObligationRecord | null> {
    const obligation = this.feeObligations.get(id);
    if (!obligation || obligation.merchantId !== merchantId) {
      return null;
    }
    return obligation;
  }

  async getFeeObligationById(id: string): Promise<FeeObligationRecord | null> {
    return this.feeObligations.get(id) ?? null;
  }

  async listFeeObligations(
    merchantId: string,
    options?: { apiKeyId?: string },
  ): Promise<FeeObligationRecord[]> {
    return [...this.feeObligations.values()]
      .filter((o) => o.merchantId === merchantId)
      .filter((o) => (options?.apiKeyId ? o.apiKeyId === options.apiKeyId : true))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async updateFeeObligation(
    id: string,
    patch: Partial<Omit<FeeObligationRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FeeObligationRecord | null> {
    const existing = this.feeObligations.get(id);
    if (!existing) {
      return null;
    }
    const updated: FeeObligationRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.feeObligations.set(id, updated);
    if (existing.status !== 'PAID' && updated.status === 'PAID') {
      metrics.recordFeeObligation('settled');
    }
    return updated;
  }

  async upsertMicroCreditAccount(input: {
    merchantId: string;
    customerRef: string;
    apiKeyId?: string | null;
    apiKeyLabel?: string | null;
    apiKeyBusinessName?: string | null;
  }): Promise<MicroCreditAccountRecord> {
    const key = `${input.merchantId}::${input.customerRef}`;
    const existingId = this.microCreditAccountsByMerchantRef.get(key);
    if (existingId) {
      const existing = this.microCreditAccounts.get(existingId);
      if (existing) {
        return existing;
      }
    }
    const now = new Date();
    const account: MicroCreditAccountRecord = {
      id: createPrefixedId('mca'),
      merchantId: input.merchantId,
      customerRef: input.customerRef,
      balanceMsats: 0n,
      totalCreditedMsats: 0n,
      totalDebitedMsats: 0n,
      apiKeyId: input.apiKeyId ?? null,
      apiKeyLabel: input.apiKeyLabel ?? null,
      apiKeyBusinessName: input.apiKeyBusinessName ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.microCreditAccounts.set(account.id, account);
    this.microCreditAccountsByMerchantRef.set(key, account.id);
    return account;
  }

  async getMicroCreditAccount(
    merchantId: string,
    accountId: string,
  ): Promise<MicroCreditAccountRecord | null> {
    const account = this.microCreditAccounts.get(accountId);
    if (!account || account.merchantId !== merchantId) {
      return null;
    }
    return account;
  }

  async listMicroCreditAccounts(
    merchantId: string,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditAccountRecord[]> {
    return [...this.microCreditAccounts.values()]
      .filter((a) => a.merchantId === merchantId)
      .filter((a) => (options?.apiKeyId ? a.apiKeyId === options.apiKeyId : true))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listMicroCreditEntries(
    accountId: string,
    limit = 20,
  ): Promise<MicroCreditLedgerEntryRecord[]> {
    return [...this.microCreditEntries.values()]
      .filter((e) => e.accountId === accountId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  async getMicroCreditEntryByIdempotency(
    idempotencyKey: string,
  ): Promise<MicroCreditLedgerEntryRecord | null> {
    const id = this.microCreditEntriesByIdempotency.get(idempotencyKey);
    return id ? (this.microCreditEntries.get(id) ?? null) : null;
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
      const account = this.microCreditAccounts.get(existingEntry.accountId);
      if (!account || account.merchantId !== input.merchantId) {
        return null;
      }
      return { account, entry: existingEntry, replay: true };
    }

    const account = await this.getMicroCreditAccount(input.merchantId, input.accountId);
    if (!account) {
      return null;
    }
    if (account.balanceMsats < input.amountMsats) {
      return null;
    }

    const now = new Date();
    const entry: MicroCreditLedgerEntryRecord = {
      id: createPrefixedId('mce'),
      accountId: account.id,
      direction: 'DEBIT',
      amountMsats: input.amountMsats,
      idempotencyKey: input.idempotencyKey,
      paymentIntentId: input.paymentIntentId ?? null,
      memo: input.memo ?? null,
      createdAt: now,
    };
    const updated: MicroCreditAccountRecord = {
      ...account,
      balanceMsats: account.balanceMsats - input.amountMsats,
      totalDebitedMsats: account.totalDebitedMsats + input.amountMsats,
      updatedAt: now,
    };
    this.microCreditAccounts.set(account.id, updated);
    this.microCreditEntries.set(entry.id, entry);
    this.microCreditEntriesByIdempotency.set(entry.idempotencyKey, entry.id);
    return { account: updated, entry, replay: false };
  }

  async createMicroCreditPendingTopup(input: {
    accountId: string;
    merchantId: string;
    paymentIntentId: string;
    amountMsats: bigint;
  }): Promise<MicroCreditPendingTopupRecord> {
    const now = new Date();
    const pending: MicroCreditPendingTopupRecord = {
      id: createPrefixedId('mct'),
      accountId: input.accountId,
      merchantId: input.merchantId,
      paymentIntentId: input.paymentIntentId,
      amountMsats: input.amountMsats,
      credited: false,
      createdAt: now,
      creditedAt: null,
    };
    this.microCreditPendingTopups.set(pending.id, pending);
    this.microCreditPendingTopupsByPayment.set(input.paymentIntentId, pending.id);
    return pending;
  }

  async getMicroCreditPendingTopupByPayment(
    paymentIntentId: string,
  ): Promise<MicroCreditPendingTopupRecord | null> {
    const id = this.microCreditPendingTopupsByPayment.get(paymentIntentId);
    return id ? (this.microCreditPendingTopups.get(id) ?? null) : null;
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
    const account = this.microCreditAccounts.get(pending.accountId);
    if (!account) {
      return null;
    }
    if (pending.credited) {
      return { account, entry: null, settled: false };
    }

    const payment = this.payments.get(paymentIntentId);
    if (!payment || (payment.status !== 'PAID' && payment.status !== 'ACCOUNTED')) {
      return { account, entry: null, settled: false };
    }

    const idempotencyKey = `microcredit-topup:${paymentIntentId}`;
    const existingEntry = await this.getMicroCreditEntryByIdempotency(idempotencyKey);
    if (existingEntry) {
      const marked: MicroCreditPendingTopupRecord = {
        ...pending,
        credited: true,
        creditedAt: existingEntry.createdAt,
      };
      this.microCreditPendingTopups.set(pending.id, marked);
      return { account, entry: existingEntry, settled: false };
    }

    const now = new Date();
    const entry: MicroCreditLedgerEntryRecord = {
      id: createPrefixedId('mce'),
      accountId: account.id,
      direction: 'CREDIT',
      amountMsats: pending.amountMsats,
      idempotencyKey,
      paymentIntentId,
      memo: 'topup_settled',
      createdAt: now,
    };
    const updated: MicroCreditAccountRecord = {
      ...account,
      balanceMsats: account.balanceMsats + pending.amountMsats,
      totalCreditedMsats: account.totalCreditedMsats + pending.amountMsats,
      updatedAt: now,
    };
    const marked: MicroCreditPendingTopupRecord = {
      ...pending,
      credited: true,
      creditedAt: now,
    };
    this.microCreditAccounts.set(account.id, updated);
    this.microCreditEntries.set(entry.id, entry);
    this.microCreditEntriesByIdempotency.set(entry.idempotencyKey, entry.id);
    this.microCreditPendingTopups.set(pending.id, marked);
    return { account: updated, entry, settled: true };
  }

  async createBitcoinAttempt(
    record: Omit<BitcoinAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<BitcoinAttemptRecord> {
    const now = new Date();
    const created: BitcoinAttemptRecord = { ...record, createdAt: now, updatedAt: now };
    this.bitcoinAttempts.set(created.paymentIntentId, created);
    return created;
  }

  async getBitcoinAttempt(paymentIntentId: string): Promise<BitcoinAttemptRecord | null> {
    return this.bitcoinAttempts.get(paymentIntentId) ?? null;
  }

  async updateBitcoinAttempt(
    paymentIntentId: string,
    patch: Partial<Omit<BitcoinAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<BitcoinAttemptRecord | null> {
    const existing = this.bitcoinAttempts.get(paymentIntentId);
    if (!existing) {
      return null;
    }
    const updated: BitcoinAttemptRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.bitcoinAttempts.set(paymentIntentId, updated);
    return updated;
  }

  async listWatchableBitcoinAttempts(): Promise<BitcoinAttemptRecord[]> {
    return [...this.bitcoinAttempts.values()].filter(
      (a) => a.txid !== null && a.status !== 'CONFIRMED_N' && a.status !== 'RBF_CONFLICT',
    );
  }

  async createLightningAttempt(
    record: Omit<LightningAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<LightningAttemptRecord> {
    const now = new Date();
    const created: LightningAttemptRecord = { ...record, createdAt: now, updatedAt: now };
    this.lightningAttempts.set(created.paymentIntentId, created);
    return created;
  }

  async getLightningAttempt(paymentIntentId: string): Promise<LightningAttemptRecord | null> {
    return this.lightningAttempts.get(paymentIntentId) ?? null;
  }

  async updateLightningAttempt(
    paymentIntentId: string,
    patch: Partial<
      Omit<LightningAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>
    >,
  ): Promise<LightningAttemptRecord | null> {
    const existing = this.lightningAttempts.get(paymentIntentId);
    if (!existing) {
      return null;
    }
    const updated: LightningAttemptRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.lightningAttempts.set(paymentIntentId, updated);
    return updated;
  }

  async listWatchableLightningAttempts(): Promise<LightningAttemptRecord[]> {
    return [...this.lightningAttempts.values()].filter(
      (a) =>
        a.status !== 'BOTH_SETTLED' &&
        a.status !== 'MERCHANT_SETTLED_OBLIGATION' &&
        a.status !== 'EXPIRED' &&
        a.status !== 'FAILED' &&
        a.status !== 'CANCELED',
    );
  }

  async createWebhookEndpoint(
    record: Omit<WebhookEndpointRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookEndpointRecord> {
    const now = new Date();
    const created: WebhookEndpointRecord = {
      id: record.id ?? createPrefixedId('wh'),
      merchantId: record.merchantId,
      url: record.url,
      secret: record.secret,
      eventTypes: record.eventTypes,
      isActive: record.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.webhooks.set(created.id, created);
    return created;
  }

  async listWebhookEndpoints(merchantId: string): Promise<WebhookEndpointRecord[]> {
    return [...this.webhooks.values()].filter((w) => w.merchantId === merchantId);
  }

  async getWebhookEndpoint(merchantId: string, id: string): Promise<WebhookEndpointRecord | null> {
    const endpoint = this.webhooks.get(id);
    if (!endpoint || endpoint.merchantId !== merchantId) {
      return null;
    }
    return endpoint;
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
    const updated: WebhookEndpointRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.webhooks.set(id, updated);
    return updated;
  }

  async deleteWebhookEndpoint(merchantId: string, id: string): Promise<boolean> {
    const existing = await this.getWebhookEndpoint(merchantId, id);
    if (!existing) {
      return false;
    }
    this.webhooks.delete(id);
    return true;
  }

  async createWebhookDelivery(
    record: Omit<WebhookDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookDeliveryRecord> {
    const now = new Date();
    const created: WebhookDeliveryRecord = {
      id: record.id ?? createPrefixedId('dlv'),
      webhookEndpointId: record.webhookEndpointId,
      eventType: record.eventType,
      eventId: record.eventId,
      payload: record.payload,
      status: record.status,
      statusCode: record.statusCode,
      attempts: record.attempts,
      nextAttemptAt: record.nextAttemptAt,
      lastError: record.lastError,
      evidenceId: record.evidenceId,
      createdAt: now,
      updatedAt: now,
    };
    this.deliveries.set(created.id, created);
    return created;
  }

  async updateWebhookDelivery(
    id: string,
    patch: Partial<
      Pick<
        WebhookDeliveryRecord,
        'status' | 'statusCode' | 'attempts' | 'nextAttemptAt' | 'lastError'
      >
    >,
  ): Promise<WebhookDeliveryRecord | null> {
    const existing = this.deliveries.get(id);
    if (!existing) {
      return null;
    }
    const updated: WebhookDeliveryRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.deliveries.set(id, updated);
    return updated;
  }

  async getWebhookDelivery(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord | null> {
    const delivery = this.deliveries.get(deliveryId);
    if (!delivery) return null;
    const endpoint = this.webhooks.get(delivery.webhookEndpointId);
    if (!endpoint || endpoint.merchantId !== merchantId) return null;
    return delivery;
  }

  async listWebhookDeliveries(merchantId: string): Promise<WebhookDeliveryRecord[]> {
    return [...this.deliveries.values()]
      .filter((d) => {
        const endpoint = this.webhooks.get(d.webhookEndpointId);
        return Boolean(endpoint && endpoint.merchantId === merchantId);
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async countPendingWebhookDeliveries(): Promise<number> {
    let pending = 0;
    for (const delivery of this.deliveries.values()) {
      if (delivery.status === 'PENDING' || delivery.status === 'FAILED') {
        pending += 1;
      }
    }
    return pending;
  }

  async getIdempotency(scope: string, key: string): Promise<IdempotencyRecord | null> {
    return this.idempotency.get(`${scope}:${key}`) ?? null;
  }

  async putIdempotency(
    record: Omit<IdempotencyRecord, 'id' | 'createdAt'> & { id?: string },
  ): Promise<IdempotencyRecord> {
    const mapKey = `${record.scope}:${record.key}`;
    const existing = this.idempotency.get(mapKey);
    if (existing) {
      return existing;
    }
    const created: IdempotencyRecord = {
      id: record.id ?? createPrefixedId('idem'),
      scope: record.scope,
      key: record.key,
      requestHash: record.requestHash,
      responseJson: record.responseJson,
      statusCode: record.statusCode,
      createdAt: new Date(),
      expiresAt: record.expiresAt,
    };
    this.idempotency.set(mapKey, created);
    return created;
  }

  async runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.exclusiveTails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.exclusiveTails.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.exclusiveTails.get(key) === tail) {
        this.exclusiveTails.delete(key);
      }
    }
  }

  async listLedgerEntries(
    merchantId: string,
    options: { cursor?: string; limit: number; apiKeyId?: string },
  ): Promise<{ items: LedgerJournalRecord[]; nextCursor: string | null }> {
    let items = [...this.ledger.values()]
      .filter((e) => e.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (options.apiKeyId) {
      items = items.filter((e) => e.apiKeyId === options.apiKeyId);
    }
    if (options.cursor) {
      const idx = items.findIndex((e) => e.id === options.cursor);
      items = idx >= 0 ? items.slice(idx + 1) : items;
    }
    const page = items.slice(0, options.limit);
    const nextCursor = items.length > options.limit ? (page[page.length - 1]?.id ?? null) : null;
    return { items: page, nextCursor };
  }

  async listLedgerEntriesForPayment(paymentIntentId: string): Promise<LedgerJournalRecord[]> {
    return [...this.ledger.values()].filter((e) => e.paymentIntentId === paymentIntentId);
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
      const payment = this.payments.get(record.paymentIntentId);
      if (payment) {
        apiKeyId = payment.apiKeyId;
        apiKeyLabel = payment.apiKeyLabel;
        apiKeyBusinessName = payment.apiKeyBusinessName;
      }
    }
    const created: LedgerJournalRecord = {
      id: record.id ?? createPrefixedId('lje'),
      merchantId: record.merchantId,
      idempotencyKey: record.idempotencyKey,
      paymentIntentId: record.paymentIntentId,
      journalCode: record.journalCode,
      description: record.description,
      apiKeyId,
      apiKeyLabel,
      apiKeyBusinessName,
      createdAt: new Date(),
      lines: record.lines,
    };
    this.ledger.set(created.id, created);
    return created;
  }

  async listExpirablePayments(now: Date): Promise<PaymentIntentRecord[]> {
    return [...this.payments.values()].filter(
      (p) =>
        OPEN_FOR_EXPIRY.has(p.status) &&
        p.expiresAt !== null &&
        p.expiresAt.getTime() <= now.getTime(),
    );
  }

  async listSettledPaymentsForReconciliation(
    merchantId: string | null,
  ): Promise<PaymentIntentRecord[]> {
    return [...this.payments.values()].filter(
      (p) =>
        (p.status === 'PAID' || p.status === 'ACCOUNTED') &&
        (merchantId === null || p.merchantId === merchantId),
    );
  }

  async enqueueOutboxEvent(input: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    availableAt?: Date;
  }): Promise<EnqueueOutboxStoreResult> {
    const existingId = this.outboxByIdempotency.get(input.idempotencyKey);
    if (existingId) {
      const existing = this.outbox.get(existingId);
      if (existing) {
        return { status: 'duplicate', event: existing };
      }
    }
    const now = new Date();
    const event: OutboxEventStoreRecord = {
      id: createPrefixedId('obx'),
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      payload: input.payload,
      status: 'PENDING',
      attempts: 0,
      availableAt: input.availableAt ?? now,
      publishedAt: null,
      lastError: null,
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };
    this.outbox.set(event.id, event);
    this.outboxByIdempotency.set(event.idempotencyKey, event.id);
    return { status: 'enqueued', event };
  }

  async claimPendingOutboxEvents(
    limit = 50,
    now: Date = new Date(),
  ): Promise<OutboxEventStoreRecord[]> {
    return [...this.outbox.values()]
      .filter(
        (e) =>
          (e.status === 'PENDING' || e.status === 'FAILED') &&
          e.availableAt.getTime() <= now.getTime(),
      )
      .sort((a, b) => a.availableAt.getTime() - b.availableAt.getTime())
      .slice(0, limit);
  }

  async updateOutboxEvent(
    id: string,
    patch: Partial<
      Pick<
        OutboxEventStoreRecord,
        'status' | 'attempts' | 'availableAt' | 'publishedAt' | 'lastError'
      >
    >,
  ): Promise<OutboxEventStoreRecord | null> {
    const existing = this.outbox.get(id);
    if (!existing) return null;
    const updated: OutboxEventStoreRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.outbox.set(id, updated);
    return updated;
  }

  async getOutboxEvent(id: string): Promise<OutboxEventStoreRecord | null> {
    return this.outbox.get(id) ?? null;
  }

  async createReconciliationRun(
    record: Omit<ReconciliationRunRecord, 'summary'> & {
      summary: ReconciliationSummary | null;
    },
  ): Promise<ReconciliationRunRecord> {
    const created: ReconciliationRunRecord = { ...record };
    this.reconciliationRuns.set(created.id, created);
    return created;
  }

  async updateReconciliationRun(
    id: string,
    patch: Partial<Pick<ReconciliationRunRecord, 'status' | 'finishedAt' | 'summary'>>,
  ): Promise<ReconciliationRunRecord | null> {
    const existing = this.reconciliationRuns.get(id);
    if (!existing) return null;
    const updated: ReconciliationRunRecord = { ...existing, ...patch };
    this.reconciliationRuns.set(id, updated);
    return updated;
  }

  async getReconciliationRun(id: string): Promise<ReconciliationRunRecord | null> {
    return this.reconciliationRuns.get(id) ?? null;
  }

  async listReconciliationRuns(merchantId: string): Promise<ReconciliationRunRecord[]> {
    return [...this.reconciliationRuns.values()]
      .filter((run) => run.merchantId === merchantId)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  }

  async createReconciliationDiscrepancy(
    record: ReconciliationDiscrepancyRecord,
  ): Promise<ReconciliationDiscrepancyRecord> {
    this.reconciliationDiscrepancies.set(record.id, record);
    return record;
  }

  async listReconciliationDiscrepancies(
    runId: string,
  ): Promise<ReconciliationDiscrepancyRecord[]> {
    return [...this.reconciliationDiscrepancies.values()].filter((d) => d.runId === runId);
  }

  // --- Phase 11 billing ---

  async createBillingPlan(
    record: Omit<BillingPlanRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<BillingPlanRecord> {
    const now = new Date();
    const created: BillingPlanRecord = { ...record, createdAt: now, updatedAt: now };
    this.billingPlans.set(created.id, created);
    return created;
  }

  async getBillingPlan(merchantId: string, id: string): Promise<BillingPlanRecord | null> {
    const plan = this.billingPlans.get(id);
    if (!plan || plan.merchantId !== merchantId) return null;
    return plan;
  }

  async listBillingPlans(
    merchantId: string,
    options?: { activeOnly?: boolean },
  ): Promise<BillingPlanRecord[]> {
    return [...this.billingPlans.values()].filter(
      (p) => p.merchantId === merchantId && (!options?.activeOnly || p.active),
    );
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
    if (!existing) return null;
    const updated: BillingPlanRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.billingPlans.set(id, updated);
    return updated;
  }

  async deleteBillingPlan(merchantId: string, id: string): Promise<boolean> {
    const existing = await this.getBillingPlan(merchantId, id);
    if (!existing) return false;
    // Soft-delete: mark inactive
    await this.updateBillingPlan(merchantId, id, { active: false });
    return true;
  }

  async createMandate(
    record: Omit<PaymentMandateRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<PaymentMandateRecord> {
    const now = new Date();
    const created: PaymentMandateRecord = { ...record, createdAt: now, updatedAt: now };
    this.mandates.set(created.id, created);
    return created;
  }

  async getMandate(merchantId: string, id: string): Promise<PaymentMandateRecord | null> {
    const m = this.mandates.get(id);
    if (!m || m.merchantId !== merchantId) return null;
    return m;
  }

  async listMandates(merchantId: string): Promise<PaymentMandateRecord[]> {
    return [...this.mandates.values()].filter((m) => m.merchantId === merchantId);
  }

  async updateMandate(
    merchantId: string,
    id: string,
    patch: Partial<
      Omit<PaymentMandateRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'nwcSecretRef'>
    >,
  ): Promise<PaymentMandateRecord | null> {
    const existing = await this.getMandate(merchantId, id);
    if (!existing) return null;
    const updated: PaymentMandateRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.mandates.set(id, updated);
    return updated;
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
    const now = new Date();
    const created: SubscriptionRecord = {
      ...record,
      apiKeyId: record.apiKeyId ?? null,
      apiKeyLabel: record.apiKeyLabel ?? null,
      apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.subscriptions.set(created.id, created);
    return created;
  }

  async getSubscription(merchantId: string, id: string): Promise<SubscriptionRecord | null> {
    const s = this.subscriptions.get(id);
    if (!s || s.merchantId !== merchantId) return null;
    return s;
  }

  async getSubscriptionById(id: string): Promise<SubscriptionRecord | null> {
    return this.subscriptions.get(id) ?? null;
  }

  async listSubscriptions(
    merchantId: string,
    options?: { status?: SubscriptionStatus; apiKeyId?: string },
  ): Promise<SubscriptionRecord[]> {
    return [...this.subscriptions.values()].filter(
      (s) =>
        s.merchantId === merchantId &&
        (!options?.status || s.status === options.status) &&
        (!options?.apiKeyId || s.apiKeyId === options.apiKeyId),
    );
  }

  async updateSubscription(
    merchantId: string,
    id: string,
    patch: Partial<Omit<SubscriptionRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<SubscriptionRecord | null> {
    const existing = await this.getSubscription(merchantId, id);
    if (!existing) return null;
    const updated: SubscriptionRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.subscriptions.set(id, updated);
    return updated;
  }

  async listSubscriptionsDueForBilling(now: Date): Promise<SubscriptionRecord[]> {
    return [...this.subscriptions.values()].filter(
      (s) =>
        (s.status === 'ACTIVE' || s.status === 'TRIALING') &&
        s.nextBillingAt.getTime() <= now.getTime(),
    );
  }

  async listSubscriptionsInDunning(now: Date): Promise<SubscriptionRecord[]> {
    return [...this.subscriptions.values()].filter(
      (s) =>
        s.status === 'PAST_DUE' &&
        s.graceEndsAt !== null &&
        s.graceEndsAt.getTime() >= now.getTime(),
    );
  }

  async createSubscriptionCycle(
    record: Omit<SubscriptionCycleRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<SubscriptionCycleRecord> {
    const now = new Date();
    const created: SubscriptionCycleRecord = { ...record, createdAt: now, updatedAt: now };
    this.subscriptionCycles.set(created.id, created);
    return created;
  }

  async updateSubscriptionCycle(
    id: string,
    patch: Partial<
      Omit<SubscriptionCycleRecord, 'id' | 'subscriptionId' | 'createdAt' | 'updatedAt'>
    >,
  ): Promise<SubscriptionCycleRecord | null> {
    const existing = this.subscriptionCycles.get(id);
    if (!existing) return null;
    const updated: SubscriptionCycleRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.subscriptionCycles.set(id, updated);
    return updated;
  }

  async listSubscriptionCycles(subscriptionId: string): Promise<SubscriptionCycleRecord[]> {
    return [...this.subscriptionCycles.values()]
      .filter((c) => c.subscriptionId === subscriptionId)
      .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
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
    const now = new Date();
    const created: InstallmentPlanRecord = {
      ...record,
      apiKeyId: record.apiKeyId ?? null,
      apiKeyLabel: record.apiKeyLabel ?? null,
      apiKeyBusinessName: record.apiKeyBusinessName ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.installmentPlans.set(created.id, created);
    return created;
  }

  async getInstallmentPlan(
    merchantId: string,
    id: string,
  ): Promise<InstallmentPlanRecord | null> {
    const p = this.installmentPlans.get(id);
    if (!p || p.merchantId !== merchantId) return null;
    return p;
  }

  async getInstallmentPlanById(id: string): Promise<InstallmentPlanRecord | null> {
    return this.installmentPlans.get(id) ?? null;
  }

  async getInstallmentPlanByIdempotency(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<InstallmentPlanRecord | null> {
    return (
      [...this.installmentPlans.values()].find(
        (p) => p.merchantId === merchantId && p.idempotencyKey === idempotencyKey,
      ) ?? null
    );
  }

  async listInstallmentPlans(
    merchantId: string,
    options?: { status?: InstallmentPlanStatus; apiKeyId?: string },
  ): Promise<InstallmentPlanRecord[]> {
    return [...this.installmentPlans.values()].filter(
      (p) =>
        p.merchantId === merchantId &&
        (!options?.status || p.status === options.status) &&
        (!options?.apiKeyId || p.apiKeyId === options.apiKeyId),
    );
  }

  async updateInstallmentPlan(
    merchantId: string,
    id: string,
    patch: Partial<
      Omit<
        InstallmentPlanRecord,
        'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'
      >
    >,
    expectedVersion?: number,
  ): Promise<InstallmentPlanRecord | null> {
    const existing = await this.getInstallmentPlan(merchantId, id);
    if (!existing) return null;
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      return null;
    }
    const updated: InstallmentPlanRecord = {
      ...existing,
      ...patch,
      version: (patch.version !== undefined ? patch.version : existing.version + 1),
      updatedAt: new Date(),
    };
    this.installmentPlans.set(id, updated);
    return updated;
  }

  async listExpirableInstallmentPlans(now: Date): Promise<InstallmentPlanRecord[]> {
    return [...this.installmentPlans.values()].filter(
      (p) =>
        (p.status === 'OPEN' || p.status === 'PARTIALLY_PAID') &&
        p.expiresAt !== null &&
        p.expiresAt.getTime() <= now.getTime(),
    );
  }

  async createInstallmentPayment(
    record: Omit<InstallmentPaymentRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<InstallmentPaymentRecord> {
    const now = new Date();
    const created: InstallmentPaymentRecord = { ...record, createdAt: now, updatedAt: now };
    this.installmentPayments.set(created.id, created);
    this.installmentPaymentsByIdempotency.set(created.idempotencyKey, created.id);
    return created;
  }

  async getInstallmentPayment(
    merchantId: string,
    id: string,
  ): Promise<InstallmentPaymentRecord | null> {
    const payment = this.installmentPayments.get(id);
    if (!payment) return null;
    const plan = this.installmentPlans.get(payment.installmentPlanId);
    if (!plan || plan.merchantId !== merchantId) return null;
    return payment;
  }

  async getInstallmentPaymentByIdempotency(
    idempotencyKey: string,
  ): Promise<InstallmentPaymentRecord | null> {
    const id = this.installmentPaymentsByIdempotency.get(idempotencyKey);
    if (!id) return null;
    return this.installmentPayments.get(id) ?? null;
  }

  async listInstallmentPayments(
    installmentPlanId: string,
  ): Promise<InstallmentPaymentRecord[]> {
    return [...this.installmentPayments.values()]
      .filter((p) => p.installmentPlanId === installmentPlanId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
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
    const existing = this.installmentPayments.get(id);
    if (!existing) return null;
    const updated: InstallmentPaymentRecord = { ...existing, ...patch, updatedAt: new Date() };
    this.installmentPayments.set(id, updated);
    return updated;
  }

  async ping(): Promise<boolean> {
    return true;
  }
}
