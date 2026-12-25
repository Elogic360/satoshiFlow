import type {
  FeeMode,
  LightningFeeStrategy,
  OutboxEventStatus,
  PaymentRail,
  PaymentStatus,
  WebhookEventType,
} from '@satoshiflow/contracts';
import type {
  ReconciliationDiscrepancyRecord,
  ReconciliationRunRecord,
  ReconciliationSummary,
} from '@satoshiflow/database';
import type { ApiKeyScope, MerchantUserRole } from '@satoshiflow/validation';

export interface MerchantRecord {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MerchantUserRecord {
  id: string;
  merchantId: string;
  email: string;
  passwordHash: string;
  role: MerchantUserRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiKeyRecord {
  id: string;
  merchantId: string;
  keyHash: string;
  /** Short lookup prefix including env marker, e.g. sf_test_ab12 */
  prefix: string;
  scopes: ApiKeyScope[];
  isLive: boolean;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface WalletConfigRecord {
  id: string;
  merchantId: string;
  onchainDescriptor: string | null;
  onchainNetwork: string | null;
  preferredScriptType: 'P2PKH' | 'P2WPKH' | 'P2WSH' | 'P2TR' | null;
  derivationIndex: number;
  lightningNodePubkey: string | null;
  lightningEndpoint: string | null;
  lightningTlsCertFingerprint: string | null;
  /** AES-256-GCM ciphertext ref — never plaintext admin macaroon */
  lightningSecretRef: string | null;
  lightningImplementation: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentIntentRecord {
  id: string;
  merchantId: string;
  status: PaymentStatus;
  rail: PaymentRail;
  feeMode: FeeMode;
  lightningFeeStrategy: LightningFeeStrategy;
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  totalAmountSats: bigint;
  feeBps: number;
  feeMsats: bigint | null;
  requiredConfirmations: number;
  merchantPaymentStatus: string;
  feePaymentStatus: string;
  settlementStatus: PaymentStatus;
  fiatAmountMinor: bigint | null;
  fiatCurrency: string | null;
  exchangeRateMinorPerBtc: bigint | null;
  quoteId: string | null;
  quoteExpiresAt: Date | null;
  idempotencyKey: string;
  externalOrderId: string | null;
  metadata: Record<string, unknown> | null;
  checkoutUrl: string | null;
  expiresAt: Date | null;
  planKind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
  feeBelowDust: boolean;
  dustThresholdSats: bigint | null;
  feeObligationId: string | null;
  merchantAddress: string | null;
  feeAddress: string | null;
  onchainUri: string | null;
  lightningMerchantInvoice: string | null;
  lightningFeeInvoice: string | null;
  lightningMerchantPaymentHash: string | null;
  lightningFeePaymentHash: string | null;
  lightningMerchantNodePubkey: string | null;
  lightningFeeNodePubkey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LightningAttemptRecord {
  id: string;
  paymentIntentId: string;
  paymentRequest: string;
  paymentHash: string;
  merchantAmountSats: bigint;
  merchantSettledAt: Date | null;
  feePaymentRequest: string | null;
  feePaymentHash: string | null;
  feeAmountSats: bigint;
  feeSettledAt: Date | null;
  merchantNodePubkey: string;
  feeNodePubkey: string | null;
  feeMode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeeObligationRecord {
  id: string;
  merchantId: string;
  paymentIntentId: string | null;
  amountSats: bigint;
  feeMsats: bigint | null;
  status: 'OPEN' | 'INVOICED' | 'PAID' | 'CANCELLED' | 'WRITTEN_OFF';
  reason:
    | 'ONCHAIN_FEE_SUB_DUST'
    | 'ONCHAIN_WALLET_NO_MULTI_OUTPUT'
    | 'LIGHTNING_MERCHANT_PAID_PERIODIC'
    | 'MERCHANT_PAYS_POLICY';
  dueAt: Date | null;
  paidAt: Date | null;
  /** Lightning payment hash of the fee-obligation settlement invoice, when issued. */
  settlementPaymentHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MicroCreditAccountRecord {
  id: string;
  merchantId: string;
  customerRef: string;
  balanceMsats: bigint;
  totalCreditedMsats: bigint;
  totalDebitedMsats: bigint;
  createdAt: Date;
  updatedAt: Date;
}

export interface MicroCreditLedgerEntryRecord {
  id: string;
  accountId: string;
  direction: 'CREDIT' | 'DEBIT';
  amountMsats: bigint;
  idempotencyKey: string;
  paymentIntentId: string | null;
  memo: string | null;
  createdAt: Date;
}

export interface MicroCreditPendingTopupRecord {
  id: string;
  accountId: string;
  merchantId: string;
  paymentIntentId: string;
  amountMsats: bigint;
  credited: boolean;
  createdAt: Date;
  creditedAt: Date | null;
}

export interface BitcoinAttemptRecord {
  id: string;
  paymentIntentId: string;
  merchantAddress: string;
  merchantDerivationIndex: number;
  merchantScriptType: 'P2PKH' | 'P2WPKH' | 'P2WSH' | 'P2TR';
  feeAddress: string | null;
  feeScriptType: 'P2PKH' | 'P2WPKH' | 'P2WSH' | 'P2TR' | null;
  feeDerivationIndex: number | null;
  usesMultiOutput: boolean;
  feeBelowDust: boolean;
  dustThresholdSats: bigint | null;
  expectedMerchantSats: bigint;
  expectedFeeSats: bigint;
  txid: string | null;
  merchantVout: number | null;
  feeVout: number | null;
  merchantReceivedSats: bigint | null;
  feeReceivedSats: bigint | null;
  confirmations: number;
  requiredConfirmations: number;
  rbfFlag: boolean;
  blockHash: string | null;
  status: string;
  psbtPlanJson: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookEndpointRecord {
  id: string;
  merchantId: string;
  url: string;
  secret: string;
  eventTypes: WebhookEventType[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhookEndpointId: string;
  eventType: WebhookEventType;
  eventId: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'DEAD_LETTER';
  statusCode: number | null;
  attempts: number;
  nextAttemptAt: Date | null;
  lastError: string | null;
  evidenceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OutboxEventStoreRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: OutboxEventStatus;
  attempts: number;
  availableAt: Date;
  publishedAt: Date | null;
  lastError: string | null;
  idempotencyKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export type EnqueueOutboxStoreResult =
  | { status: 'enqueued'; event: OutboxEventStoreRecord }
  | { status: 'duplicate'; event: OutboxEventStoreRecord };

export interface IdempotencyRecord {
  id: string;
  scope: string;
  key: string;
  requestHash: string;
  responseJson: unknown;
  statusCode: number;
  createdAt: Date;
  expiresAt: Date | null;
}

export interface LedgerJournalRecord {
  id: string;
  merchantId: string;
  idempotencyKey: string;
  paymentIntentId: string | null;
  journalCode: string;
  description: string | null;
  createdAt: Date;
  lines: Array<{
    accountCode: string;
    direction: 'DEBIT' | 'CREDIT';
    amountSats: bigint;
    memo: string | null;
  }>;
}

export interface AppStore {
  createMerchant(input: {
    name: string;
    slug: string;
    email: string;
    passwordHash: string;
    role?: MerchantUserRole;
  }): Promise<{ merchant: MerchantRecord; user: MerchantUserRecord }>;

  findUserByEmail(email: string): Promise<MerchantUserRecord | null>;
  findUserById(id: string): Promise<MerchantUserRecord | null>;
  findMerchantById(id: string): Promise<MerchantRecord | null>;
  findMerchantBySlug(slug: string): Promise<MerchantRecord | null>;
  createUser(input: {
    merchantId: string;
    email: string;
    passwordHash: string;
    role: MerchantUserRole;
  }): Promise<MerchantUserRecord>;

  createApiKey(record: Omit<ApiKeyRecord, 'id' | 'createdAt' | 'lastUsedAt' | 'revokedAt'> & {
    id?: string;
  }): Promise<ApiKeyRecord>;
  listApiKeys(merchantId: string): Promise<ApiKeyRecord[]>;
  findApiKeyByPrefix(prefix: string): Promise<ApiKeyRecord | null>;
  revokeApiKey(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord | null>;
  touchApiKey(apiKeyId: string): Promise<void>;

  upsertWalletConfig(
    merchantId: string,
    patch: Partial<Omit<WalletConfigRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<WalletConfigRecord>;
  getWalletConfig(merchantId: string): Promise<WalletConfigRecord | null>;
  /** Atomically allocate and return the next derivation index for a merchant. */
  allocateDerivationIndex(merchantId: string): Promise<number>;

  createPayment(
    record: Omit<PaymentIntentRecord, 'createdAt' | 'updatedAt' | 'feeMsats' | 'requiredConfirmations'> & {
      feeMsats?: bigint | null;
      requiredConfirmations?: number;
    },
  ): Promise<PaymentIntentRecord>;
  getPayment(merchantId: string, paymentId: string): Promise<PaymentIntentRecord | null>;
  getPaymentById(paymentId: string): Promise<PaymentIntentRecord | null>;
  getPaymentByIdempotency(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<PaymentIntentRecord | null>;
  listPayments(
    merchantId: string,
    options: { cursor?: string; limit: number; status?: PaymentStatus },
  ): Promise<{ items: PaymentIntentRecord[]; nextCursor: string | null }>;
  updatePaymentStatus(
    merchantId: string,
    paymentId: string,
    status: PaymentStatus,
  ): Promise<PaymentIntentRecord | null>;
  patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<
      Omit<PaymentIntentRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt' | 'idempotencyKey'>
    >,
  ): Promise<PaymentIntentRecord | null>;

  createFeeObligation(
    record: Omit<
      FeeObligationRecord,
      'createdAt' | 'updatedAt' | 'feeMsats' | 'settlementPaymentHash'
    > & {
      feeMsats?: bigint | null;
      settlementPaymentHash?: string | null;
    },
  ): Promise<FeeObligationRecord>;
  getFeeObligation(merchantId: string, id: string): Promise<FeeObligationRecord | null>;
  getFeeObligationById(id: string): Promise<FeeObligationRecord | null>;
  listFeeObligations(merchantId: string): Promise<FeeObligationRecord[]>;
  updateFeeObligation(
    id: string,
    patch: Partial<Omit<FeeObligationRecord, 'id' | 'merchantId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FeeObligationRecord | null>;

  upsertMicroCreditAccount(input: {
    merchantId: string;
    customerRef: string;
  }): Promise<MicroCreditAccountRecord>;
  getMicroCreditAccount(
    merchantId: string,
    accountId: string,
  ): Promise<MicroCreditAccountRecord | null>;
  listMicroCreditEntries(
    accountId: string,
    limit?: number,
  ): Promise<MicroCreditLedgerEntryRecord[]>;
  getMicroCreditEntryByIdempotency(
    idempotencyKey: string,
  ): Promise<MicroCreditLedgerEntryRecord | null>;
  /**
   * Atomically debit amountMsats when balance is sufficient.
   * Returns null when insufficient (caller maps to HTTP 402 / L402).
   * Idempotent on idempotencyKey (replay returns existing entry + account).
   */
  debitMicroCredit(input: {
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
  } | null>;
  createMicroCreditPendingTopup(input: {
    accountId: string;
    merchantId: string;
    paymentIntentId: string;
    amountMsats: bigint;
  }): Promise<MicroCreditPendingTopupRecord>;
  getMicroCreditPendingTopupByPayment(
    paymentIntentId: string,
  ): Promise<MicroCreditPendingTopupRecord | null>;
  /**
   * Credit balance ONLY after a node-verified payment reaches PAID/ACCOUNTED.
   * Idempotent: second call is a no-op once credited=true.
   */
  settleMicroCreditTopupFromPayment(paymentIntentId: string): Promise<{
    account: MicroCreditAccountRecord;
    entry: MicroCreditLedgerEntryRecord | null;
    settled: boolean;
  } | null>;

  createBitcoinAttempt(
    record: Omit<BitcoinAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<BitcoinAttemptRecord>;
  getBitcoinAttempt(paymentIntentId: string): Promise<BitcoinAttemptRecord | null>;
  updateBitcoinAttempt(
    paymentIntentId: string,
    patch: Partial<Omit<BitcoinAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<BitcoinAttemptRecord | null>;
  listWatchableBitcoinAttempts(): Promise<BitcoinAttemptRecord[]>;

  createLightningAttempt(
    record: Omit<LightningAttemptRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<LightningAttemptRecord>;
  getLightningAttempt(paymentIntentId: string): Promise<LightningAttemptRecord | null>;
  updateLightningAttempt(
    paymentIntentId: string,
    patch: Partial<Omit<LightningAttemptRecord, 'id' | 'paymentIntentId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<LightningAttemptRecord | null>;
  listWatchableLightningAttempts(): Promise<LightningAttemptRecord[]>;

  createWebhookEndpoint(
    record: Omit<WebhookEndpointRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookEndpointRecord>;
  listWebhookEndpoints(merchantId: string): Promise<WebhookEndpointRecord[]>;
  getWebhookEndpoint(merchantId: string, id: string): Promise<WebhookEndpointRecord | null>;
  updateWebhookEndpoint(
    merchantId: string,
    id: string,
    patch: Partial<Pick<WebhookEndpointRecord, 'url' | 'eventTypes' | 'isActive'>>,
  ): Promise<WebhookEndpointRecord | null>;
  deleteWebhookEndpoint(merchantId: string, id: string): Promise<boolean>;

  createWebhookDelivery(
    record: Omit<WebhookDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<WebhookDeliveryRecord>;
  updateWebhookDelivery(
    id: string,
    patch: Partial<
      Pick<
        WebhookDeliveryRecord,
        'status' | 'statusCode' | 'attempts' | 'nextAttemptAt' | 'lastError'
      >
    >,
  ): Promise<WebhookDeliveryRecord | null>;
  getWebhookDelivery(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord | null>;
  listWebhookDeliveries(merchantId: string): Promise<WebhookDeliveryRecord[]>;
  countPendingWebhookDeliveries(): Promise<number>;

  getIdempotency(scope: string, key: string): Promise<IdempotencyRecord | null>;
  putIdempotency(record: Omit<IdempotencyRecord, 'id' | 'createdAt'> & { id?: string }): Promise<IdempotencyRecord>;
  /** Serialize first-write payment creates that share an idempotency scope+key. */
  runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T>;

  listLedgerEntries(
    merchantId: string,
    options: { cursor?: string; limit: number },
  ): Promise<{ items: LedgerJournalRecord[]; nextCursor: string | null }>;
  listLedgerEntriesForPayment(paymentIntentId: string): Promise<LedgerJournalRecord[]>;
  appendLedgerJournal(record: Omit<LedgerJournalRecord, 'id' | 'createdAt'> & { id?: string }): Promise<LedgerJournalRecord>;

  /** Payments with expiresAt <= now still in open statuses. */
  listExpirablePayments(now: Date): Promise<PaymentIntentRecord[]>;
  /** Settled (PAID/ACCOUNTED) payments for reconciliation. */
  listSettledPaymentsForReconciliation(
    merchantId: string | null,
  ): Promise<PaymentIntentRecord[]>;

  enqueueOutboxEvent(input: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    availableAt?: Date;
  }): Promise<EnqueueOutboxStoreResult>;
  claimPendingOutboxEvents(limit?: number, now?: Date): Promise<OutboxEventStoreRecord[]>;
  updateOutboxEvent(
    id: string,
    patch: Partial<
      Pick<
        OutboxEventStoreRecord,
        'status' | 'attempts' | 'availableAt' | 'publishedAt' | 'lastError'
      >
    >,
  ): Promise<OutboxEventStoreRecord | null>;
  getOutboxEvent(id: string): Promise<OutboxEventStoreRecord | null>;

  createReconciliationRun(
    record: Omit<ReconciliationRunRecord, 'summary'> & {
      summary: ReconciliationSummary | null;
    },
  ): Promise<ReconciliationRunRecord>;
  updateReconciliationRun(
    id: string,
    patch: Partial<
      Pick<ReconciliationRunRecord, 'status' | 'finishedAt' | 'summary'>
    >,
  ): Promise<ReconciliationRunRecord | null>;
  getReconciliationRun(id: string): Promise<ReconciliationRunRecord | null>;
  createReconciliationDiscrepancy(
    record: ReconciliationDiscrepancyRecord,
  ): Promise<ReconciliationDiscrepancyRecord>;
  listReconciliationDiscrepancies(
    runId: string,
  ): Promise<ReconciliationDiscrepancyRecord[]>;

  ping(): Promise<boolean>;
}
