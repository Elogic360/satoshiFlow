import { SatoshiFlowValidationError } from './errors.js';
import { HttpClient } from './http.js';
import { CheckoutResource } from './resources/checkout.js';
import { FeeObligationsResource } from './resources/fee-obligations.js';
import { LedgerResource } from './resources/ledger.js';
import { MicrocreditsResource } from './resources/microcredits.js';
import { PaymentsResource } from './resources/payments.js';
import { InstallmentPlansResource } from './resources/installment-plans.js';
import { MandatesResource } from './resources/mandates.js';
import { PlansResource } from './resources/plans.js';
import { ReconciliationResource } from './resources/reconciliation.js';
import { SubscriptionsResource } from './resources/subscriptions.js';
import { WebhooksResource } from './resources/webhooks.js';
import {
  constructEvent,
  verifyWebhookSignature,
  type ConstructEventOptions,
  type VerifyWebhookSignatureOptions,
} from './webhooks.js';
import type {
  BitcoinPayToManyResponse,
  CancelPaymentResult,
  CreateMicroCreditAccountInput,
  CreateMicroCreditTopupInput,
  CreatePaymentInput,
  CreateReconciliationRunInput,
  CreateWebhookEndpointInput,
  DebitMicroCreditInput,
  FeeObligation,
  LightningPaymentDetails,
  ListLedgerEntriesResult,
  ListPaymentsResult,
  MicroCreditAccount,
  MicroCreditDebitResult,
  MicroCreditTopupResult,
  PaymentResponse,
  PaymentStatus,
  PublicCheckoutView,
  ReconciliationRun,
  SatoshiFlowEnvironment,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
  VerifyPsbtInput,
  VerifyPsbtResponse,
  WebhookDelivery,
  WebhookDeliveryReplayResult,
  WebhookEndpoint,
  WebhookEnvelope,
} from './types.js';
import { LIVE_BASE_URL, SANDBOX_BASE_URL } from './types.js';

export interface SatoshiFlowClientOptions {
  /**
   * API base URL. Required when environment is `custom` or omitted with an explicit baseUrl.
   * Defaults from `environment`: sandbox → sandbox.api.satoshiflow.dev, live → api.satoshiflow.dev.
   */
  baseUrl?: string;
  /** Merchant API key (`sf_test_…` or `sf_live_…`). */
  apiKey: string;
  /** Selects default base URL and validates key prefix. Default: inferred from key prefix. */
  environment?: SatoshiFlowEnvironment;
  fetchImpl?: typeof fetch;
  /** Max retries for idempotency-safe 429/5xx (default 3). */
  maxRetries?: number;
  initialBackoffMs?: number;
  maxBackoffMs?: number;
  /** Skip sandbox/live key↔URL validation (tests / local). */
  allowMismatchedKey?: boolean;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Public TypeScript SDK — consumes ONLY the public REST API.
 * Must not import packages/database or internal server modules.
 */
export class SatoshiFlowClient {
  readonly payments: PaymentsResource;
  readonly checkout: CheckoutResource;
  readonly webhooks: WebhooksResource;
  readonly feeObligations: FeeObligationsResource;
  readonly microcredits: MicrocreditsResource;
  readonly ledger: LedgerResource;
  readonly reconciliation: ReconciliationResource;
  readonly plans: PlansResource;
  readonly mandates: MandatesResource;
  readonly subscriptions: SubscriptionsResource;
  readonly installmentPlans: InstallmentPlansResource;

  private readonly http: HttpClient;
  private readonly baseUrl: string;

  constructor(options: SatoshiFlowClientOptions) {
    const environment = resolveEnvironment(options);
    const baseUrl = resolveBaseUrl(options, environment);
    validateApiKeyEnvironment(options.apiKey, environment, baseUrl, options.allowMismatchedKey === true);

    this.baseUrl = baseUrl;
    this.http = new HttpClient({
      baseUrl,
      apiKey: options.apiKey,
      fetchImpl: options.fetchImpl ?? fetch,
      maxRetries: options.maxRetries ?? 3,
      initialBackoffMs: options.initialBackoffMs ?? 200,
      maxBackoffMs: options.maxBackoffMs ?? 5_000,
      ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
    });

    this.payments = new PaymentsResource(this.http);
    this.checkout = new CheckoutResource(this.http, baseUrl, options.fetchImpl ?? fetch);
    this.webhooks = new WebhooksResource(this.http);
    this.feeObligations = new FeeObligationsResource(this.http);
    this.microcredits = new MicrocreditsResource(this.http);
    this.ledger = new LedgerResource(this.http);
    this.reconciliation = new ReconciliationResource(this.http);
    this.plans = new PlansResource(this.http);
    this.mandates = new MandatesResource(this.http);
    this.subscriptions = new SubscriptionsResource(this.http);
    this.installmentPlans = new InstallmentPlansResource(this.http);
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  // --- Backward-compatible top-level helpers ---

  createPayment(input: CreatePaymentInput): Promise<PaymentResponse> {
    return this.payments.create(input);
  }

  getPayment(id: string): Promise<PaymentResponse> {
    return this.payments.get(id);
  }

  listPayments(options?: {
    cursor?: string;
    limit?: number;
    status?: PaymentStatus;
  }): Promise<ListPaymentsResult> {
    return this.payments.list(options);
  }

  cancelPayment(id: string): Promise<CancelPaymentResult> {
    return this.payments.cancel(id);
  }

  getBitcoinPayToMany(id: string): Promise<BitcoinPayToManyResponse> {
    return this.payments.getBitcoinPayToMany(id);
  }

  verifyBitcoinPsbt(id: string, input: VerifyPsbtInput): Promise<VerifyPsbtResponse> {
    return this.payments.verifyBitcoinPsbt(id, input);
  }

  getLightning(id: string): Promise<LightningPaymentDetails> {
    return this.payments.getLightning(id);
  }

  getCheckout(token: string): Promise<PublicCheckoutView> {
    return this.checkout.get(token);
  }

  createWebhook(input: CreateWebhookEndpointInput): Promise<WebhookEndpoint> {
    return this.webhooks.create(input);
  }

  listWebhooks(): Promise<{ data: WebhookEndpoint[] }> {
    return this.webhooks.list();
  }

  deleteWebhook(id: string): Promise<void> {
    return this.webhooks.delete(id);
  }

  replayWebhookDelivery(id: string): Promise<WebhookDeliveryReplayResult> {
    return this.webhooks.replayDelivery(id);
  }

  listFeeObligations(): Promise<{ data: FeeObligation[] }> {
    return this.feeObligations.list();
  }

  createFeeSettleInvoice(
    id: string,
    input?: SettleFeeObligationInput,
  ): Promise<SettleFeeObligationResult> {
    return this.feeObligations.createSettleInvoice(id, input);
  }

  createMicroCreditAccount(input: CreateMicroCreditAccountInput): Promise<MicroCreditAccount> {
    return this.microcredits.createAccount(input);
  }

  getMicroCreditAccount(id: string): Promise<MicroCreditAccount> {
    return this.microcredits.getAccount(id);
  }

  createMicroCreditTopup(
    id: string,
    input: CreateMicroCreditTopupInput,
  ): Promise<MicroCreditTopupResult> {
    return this.microcredits.createTopup(id, input);
  }

  debitMicroCredit(id: string, input: DebitMicroCreditInput): Promise<MicroCreditDebitResult> {
    return this.microcredits.debit(id, input);
  }

  listWebhookDeliveries(): Promise<{ data: WebhookDelivery[] }> {
    return this.webhooks.listDeliveries();
  }

  listLedgerEntries(options?: {
    cursor?: string;
    limit?: number;
  }): Promise<ListLedgerEntriesResult> {
    return this.ledger.listEntries(options);
  }

  createReconciliationRun(input?: CreateReconciliationRunInput): Promise<ReconciliationRun> {
    return this.reconciliation.createRun(input);
  }

  getReconciliationRun(id: string): Promise<ReconciliationRun> {
    return this.reconciliation.getRun(id);
  }

  /**
   * Verify X-SatoshiFlow-Signature: t=<unix>,v1=<hex>
   * HMAC_SHA256(secret, `${t}.${rawBody}`) within replay window (default 300s).
   */
  static verifyWebhookSignature(
    secret: string,
    rawBody: string,
    signatureHeader: string,
    options?: VerifyWebhookSignatureOptions,
  ): boolean {
    return verifyWebhookSignature(secret, rawBody, signatureHeader, options);
  }

  verifyWebhookSignature(
    secret: string,
    rawBody: string,
    signatureHeader: string,
    options?: VerifyWebhookSignatureOptions,
  ): boolean {
    return SatoshiFlowClient.verifyWebhookSignature(secret, rawBody, signatureHeader, options);
  }

  static constructEvent(
    rawBody: string,
    signatureHeader: string,
    secret: string,
    options?: ConstructEventOptions,
  ): WebhookEnvelope {
    return constructEvent(rawBody, signatureHeader, secret, options);
  }

  constructEvent(
    rawBody: string,
    signatureHeader: string,
    secret: string,
    options?: ConstructEventOptions,
  ): WebhookEnvelope {
    return SatoshiFlowClient.constructEvent(rawBody, signatureHeader, secret, options);
  }
}

function resolveEnvironment(options: SatoshiFlowClientOptions): SatoshiFlowEnvironment {
  if (options.environment) {
    return options.environment;
  }
  if (options.apiKey.startsWith('sf_live_')) {
    return options.baseUrl ? 'custom' : 'live';
  }
  if (options.apiKey.startsWith('sf_test_')) {
    return options.baseUrl ? 'custom' : 'sandbox';
  }
  return 'custom';
}

function resolveBaseUrl(
  options: SatoshiFlowClientOptions,
  environment: SatoshiFlowEnvironment,
): string {
  if (options.baseUrl) {
    return options.baseUrl.replace(/\/$/, '');
  }
  if (environment === 'live') {
    return LIVE_BASE_URL;
  }
  if (environment === 'sandbox') {
    return SANDBOX_BASE_URL;
  }
  throw new SatoshiFlowValidationError(
    'baseUrl is required when environment is custom or the API key prefix is not sf_test_/sf_live_',
    { status: 400, code: 'INVALID_ARGUMENT' },
  );
}

function validateApiKeyEnvironment(
  apiKey: string,
  environment: SatoshiFlowEnvironment,
  baseUrl: string,
  allowMismatched: boolean,
): void {
  if (!apiKey.startsWith('sf_test_') && !apiKey.startsWith('sf_live_')) {
    throw new SatoshiFlowValidationError(
      'apiKey must start with sf_test_ (sandbox) or sf_live_ (live)',
      { status: 400, code: 'INVALID_ARGUMENT' },
    );
  }

  if (allowMismatched || environment === 'custom') {
    return;
  }

  const isLiveKey = apiKey.startsWith('sf_live_');
  const isTestKey = apiKey.startsWith('sf_test_');
  const looksLocal =
    baseUrl.includes('localhost') ||
    baseUrl.includes('127.0.0.1') ||
    baseUrl.startsWith('http://api.test');

  if (looksLocal) {
    return;
  }

  if (environment === 'live' && !isLiveKey) {
    throw new SatoshiFlowValidationError(
      'Live environment requires an sf_live_ API key',
      { status: 400, code: 'INVALID_ARGUMENT' },
    );
  }
  if (environment === 'sandbox' && !isTestKey) {
    throw new SatoshiFlowValidationError(
      'Sandbox environment requires an sf_test_ API key',
      { status: 400, code: 'INVALID_ARGUMENT' },
    );
  }
  if (isLiveKey && baseUrl.includes('sandbox')) {
    throw new SatoshiFlowValidationError(
      'sf_live_ keys must not target a sandbox base URL',
      { status: 400, code: 'INVALID_ARGUMENT' },
    );
  }
  if (isTestKey && baseUrl === LIVE_BASE_URL) {
    throw new SatoshiFlowValidationError(
      'sf_test_ keys must not target the live base URL',
      { status: 400, code: 'INVALID_ARGUMENT' },
    );
  }
}
