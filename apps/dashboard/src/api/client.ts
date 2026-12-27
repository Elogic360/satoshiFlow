import type {
  ApiKeyCreated,
  ApiKeyPublic,
  AuthSessionResponse,
  BillingPlan,
  CancelPaymentResult,
  CreateApiKeyRequest,
  CreateBillingPlanInput,
  CreateInstallmentPartialPaymentResult,
  CreateInstallmentPaymentInput,
  CreateInstallmentPlanInput,
  CreateMandateInput,
  CreateMicroCreditAccountInput,
  CreateMicroCreditTopupInput,
  CreateReconciliationRunInput,
  CreateSubscriptionInput,
  CreateWebhookEndpointInput,
  DebitMicroCreditInput,
  ErrorEnvelope,
  FeeObligation,
  InstallmentPlan,
  LedgerEntry,
  LightningPaymentDetails,
  ListBillingPlansResult,
  ListFeeObligationsQuery,
  ListInstallmentPlansQuery,
  ListInstallmentPlansResult,
  ListLedgerEntriesResult,
  ListLedgerQuery,
  ListMandatesResult,
  ListMicroCreditAccountsResult,
  ListPaymentsQuery,
  ListPaymentsResult,
  ListSubscriptionsQuery,
  ListSubscriptionsResult,
  LoginRequest,
  Mandate,
  MerchantWalletConfig,
  MicroCreditAccount,
  MicroCreditDebitResult,
  MicroCreditTopupResult,
  OnchainWalletConfigRequest,
  LightningWalletConfigRequest,
  OpenApiDocument,
  PaymentResponse,
  ReconciliationByApiKeyResult,
  ReconciliationByApiKeyRow,
  ReconciliationRun,
  RegisterMerchantRequest,
  RenewSubscriptionInput,
  RenewSubscriptionResult,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
  Subscription,
  TokenPair,
  UpdateBillingPlanInput,
  UpdateWebhookEndpointRequest,
  WebhookDelivery,
  WebhookDeliveryReplayResult,
  WebhookEndpoint,
} from './types.js';

const ACCESS_TOKEN_KEY = 'sf_dashboard_access_token';
const REFRESH_TOKEN_KEY = 'sf_dashboard_refresh_token';
const LAST_RECON_RUN_KEY = 'sf_dashboard_last_recon_run_id';

export function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  return typeof fromEnv === 'string' && fromEnv.length > 0 ? fromEnv : 'http://localhost:3000';
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: ErrorEnvelope['error'] | undefined;

  constructor(status: number, message: string, body?: ErrorEnvelope['error']) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = body?.code ?? 'unknown';
    this.body = body;
  }
}

export class DashboardApiClient {
  private accessToken: string | null;
  private refreshToken: string | null;
  private refreshInFlight: Promise<void> | null = null;

  constructor(private readonly baseUrl: string = getApiBaseUrl()) {
    this.accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY);
    this.refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  }

  get hasSession(): boolean {
    return this.accessToken !== null;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  setTokens(tokens: TokenPair): void {
    this.accessToken = tokens.accessToken;
    this.refreshToken = tokens.refreshToken;
    sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
  }

  clearTokens(): void {
    this.accessToken = null;
    this.refreshToken = null;
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem(LAST_RECON_RUN_KEY);
  }

  static getLastReconciliationRunId(): string | null {
    return sessionStorage.getItem(LAST_RECON_RUN_KEY);
  }

  static setLastReconciliationRunId(id: string): void {
    sessionStorage.setItem(LAST_RECON_RUN_KEY, id);
  }

  private async parseError(response: Response): Promise<ApiClientError> {
    let body: ErrorEnvelope | undefined;
    try {
      body = (await response.json()) as ErrorEnvelope;
    } catch {
      body = undefined;
    }
    const issueMessages = extractValidationMessages(body);
    const message =
      issueMessages.length > 0
        ? issueMessages.join(' ')
        : (body?.error.message ?? response.statusText);
    return new ApiClientError(response.status, message, body?.error);
  }

  private async refreshAccessToken(): Promise<void> {
    if (!this.refreshToken) {
      throw new ApiClientError(401, 'Not authenticated');
    }
    if (this.refreshInFlight) {
      await this.refreshInFlight;
      return;
    }
    this.refreshInFlight = (async () => {
      const res = await fetch(`${this.baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken: this.refreshToken }),
      });
      if (!res.ok) {
        this.clearTokens();
        throw await this.parseError(res);
      }
      const tokens = (await res.json()) as TokenPair;
      this.setTokens(tokens);
    })().finally(() => {
      this.refreshInFlight = null;
    });
    await this.refreshInFlight;
  }

  private async request<T>(
    path: string,
    init: RequestInit & { auth?: boolean } = {},
    retried = false,
  ): Promise<T> {
    const { auth = true, ...fetchInit } = init;
    const headers = new Headers(fetchInit.headers);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (auth && this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...fetchInit,
      headers,
    });

    if (response.status === 401 && auth && !retried && this.refreshToken) {
      await this.refreshAccessToken();
      return this.request<T>(path, init, true);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    if (!response.ok) {
      throw await this.parseError(response);
    }

    const text = await response.text();
    if (text.length === 0) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  async registerMerchant(body: RegisterMerchantRequest): Promise<AuthSessionResponse> {
    const session = await this.request<AuthSessionResponse>('/v1/merchants/register', {
      method: 'POST',
      auth: false,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    this.setTokens(session.tokens);
    return session;
  }

  async login(body: LoginRequest): Promise<AuthSessionResponse> {
    const session = await this.request<AuthSessionResponse>('/v1/auth/login', {
      method: 'POST',
      auth: false,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    this.setTokens(session.tokens);
    return session;
  }

  listPayments(query: ListPaymentsQuery = {}): Promise<ListPaymentsResult> {
    const params = new URLSearchParams();
    if (query.cursor) {
      params.set('cursor', query.cursor);
    }
    if (query.limit !== undefined) {
      params.set('limit', String(query.limit));
    }
    if (query.status) {
      params.set('status', query.status);
    }
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<ListPaymentsResult>(`/v1/payments${qs ? `?${qs}` : ''}`);
  }

  getPayment(id: string): Promise<PaymentResponse> {
    return this.request<PaymentResponse>(`/v1/payments/${encodeURIComponent(id)}`);
  }

  getPaymentLightning(id: string): Promise<LightningPaymentDetails> {
    return this.request<LightningPaymentDetails>(`/v1/payments/${encodeURIComponent(id)}/lightning`);
  }

  cancelPayment(id: string): Promise<CancelPaymentResult> {
    return this.request<CancelPaymentResult>(`/v1/payments/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  createPayment(
    body: Record<string, unknown>,
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<PaymentResponse> {
    return this.request<PaymentResponse>('/v1/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
  }

  getWallets(): Promise<MerchantWalletConfig> {
    return this.request<MerchantWalletConfig>('/v1/wallets');
  }

  putOnchainWallet(body: OnchainWalletConfigRequest): Promise<MerchantWalletConfig> {
    return this.request<MerchantWalletConfig>('/v1/wallets/onchain', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  putLightningWallet(body: LightningWalletConfigRequest): Promise<MerchantWalletConfig> {
    return this.request<MerchantWalletConfig>('/v1/wallets/lightning', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  listLedgerEntries(query: ListLedgerQuery = {}): Promise<ListLedgerEntriesResult> {
    const params = new URLSearchParams();
    if (query.cursor) {
      params.set('cursor', query.cursor);
    }
    if (query.limit !== undefined) {
      params.set('limit', String(query.limit));
    }
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<ListLedgerEntriesResult>(`/v1/ledger/entries${qs ? `?${qs}` : ''}`);
  }

  listFeeObligations(query: ListFeeObligationsQuery = {}): Promise<{ data: FeeObligation[] }> {
    const params = new URLSearchParams();
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<{ data: FeeObligation[] }>(`/v1/fee-obligations${qs ? `?${qs}` : ''}`);
  }

  settleFeeObligation(
    id: string,
    body: SettleFeeObligationInput = {},
  ): Promise<SettleFeeObligationResult> {
    return this.request<SettleFeeObligationResult>(
      `/v1/fee-obligations/${encodeURIComponent(id)}/settle-invoice`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
  }

  listWebhooks(): Promise<{ data: WebhookEndpoint[] }> {
    return this.request<{ data: WebhookEndpoint[] }>('/v1/webhooks');
  }

  createWebhook(body: CreateWebhookEndpointInput): Promise<WebhookEndpoint> {
    return this.request<WebhookEndpoint>('/v1/webhooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  updateWebhook(id: string, body: UpdateWebhookEndpointRequest): Promise<WebhookEndpoint> {
    return this.request<WebhookEndpoint>(`/v1/webhooks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  deleteWebhook(id: string): Promise<void> {
    return this.request<void>(`/v1/webhooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  listWebhookDeliveries(): Promise<{ data: WebhookDelivery[] }> {
    return this.request<{ data: WebhookDelivery[] }>('/v1/webhooks/deliveries');
  }

  replayWebhookDelivery(id: string): Promise<WebhookDeliveryReplayResult> {
    return this.request<WebhookDeliveryReplayResult>(
      `/v1/webhooks/deliveries/${encodeURIComponent(id)}/replay`,
      { method: 'POST' },
    );
  }

  createReconciliationRun(body: CreateReconciliationRunInput = {}): Promise<ReconciliationRun> {
    return this.request<ReconciliationRun>('/v1/reconciliation/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  getReconciliationRun(id: string): Promise<ReconciliationRun> {
    return this.request<ReconciliationRun>(`/v1/reconciliation/runs/${encodeURIComponent(id)}`);
  }

  async getReconciliationByApiKey(query: { apiKeyId?: string } = {}): Promise<ReconciliationByApiKeyResult> {
    const params = new URLSearchParams();
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    try {
      const raw = await this.request<unknown>(`/v1/reconciliation/by-api-key${qs ? `?${qs}` : ''}`);
      return normalizeReconciliationByApiKey(raw);
    } catch (err) {
      if (isMissingEndpoint(err)) {
        return { data: [] };
      }
      throw err;
    }
  }

  listApiKeys(): Promise<{ data: ApiKeyPublic[] }> {
    return this.request<{ data: ApiKeyPublic[] }>('/v1/api-keys');
  }

  createApiKey(body: CreateApiKeyRequest): Promise<ApiKeyCreated> {
    return this.request<ApiKeyCreated>('/v1/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  revokeApiKey(id: string): Promise<ApiKeyPublic> {
    return this.request<ApiKeyPublic>(`/v1/api-keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  getOpenApiDocument(): Promise<OpenApiDocument> {
    return this.request<OpenApiDocument>('/v1/openapi.json', { auth: false });
  }

  listPlans(query: { activeOnly?: boolean; apiKeyId?: string } = {}): Promise<ListBillingPlansResult> {
    const params = new URLSearchParams();
    if (query.activeOnly) {
      params.set('active', 'true');
    }
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<ListBillingPlansResult>(`/v1/plans${qs ? `?${qs}` : ''}`);
  }

  getPlan(id: string): Promise<BillingPlan> {
    return this.request<BillingPlan>(`/v1/plans/${encodeURIComponent(id)}`);
  }

  createPlan(body: CreateBillingPlanInput): Promise<BillingPlan> {
    return this.request<BillingPlan>('/v1/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  updatePlan(id: string, body: UpdateBillingPlanInput): Promise<BillingPlan> {
    return this.request<BillingPlan>(`/v1/plans/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  deletePlan(id: string): Promise<void> {
    return this.request<void>(`/v1/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  listSubscriptions(query: ListSubscriptionsQuery = {}): Promise<ListSubscriptionsResult> {
    const params = new URLSearchParams();
    if (query.status) {
      params.set('status', query.status);
    }
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<ListSubscriptionsResult>(`/v1/subscriptions${qs ? `?${qs}` : ''}`);
  }

  getSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>(`/v1/subscriptions/${encodeURIComponent(id)}`);
  }

  createSubscription(body: CreateSubscriptionInput): Promise<Subscription> {
    return this.request<Subscription>('/v1/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  pauseSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>(`/v1/subscriptions/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
    });
  }

  resumeSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>(`/v1/subscriptions/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
    });
  }

  cancelSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>(`/v1/subscriptions/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  renewSubscription(
    id: string,
    body: RenewSubscriptionInput = {},
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<RenewSubscriptionResult> {
    const payload: { preview?: boolean } = {};
    if (body.preview !== undefined) {
      payload.preview = body.preview;
    }
    return this.request<RenewSubscriptionResult>(`/v1/subscriptions/${encodeURIComponent(id)}/renew`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    });
  }

  async listMandates(): Promise<ListMandatesResult> {
    try {
      const raw = await this.request<ListMandatesResult | Mandate[]>('/v1/mandates');
      if (Array.isArray(raw)) {
        return { data: raw };
      }
      return { data: raw.data ?? [] };
    } catch (err) {
      if (isMissingEndpoint(err)) {
        return { data: [] };
      }
      throw err;
    }
  }

  getMandate(id: string): Promise<Mandate> {
    return this.request<Mandate>(`/v1/mandates/${encodeURIComponent(id)}`);
  }

  createMandate(body: CreateMandateInput): Promise<Mandate> {
    return this.request<Mandate>('/v1/mandates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  revokeMandate(id: string): Promise<Mandate> {
    return this.request<Mandate>(`/v1/mandates/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    });
  }

  pauseMandate(id: string): Promise<Mandate> {
    return this.request<Mandate>(`/v1/mandates/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
    });
  }

  resumeMandate(id: string): Promise<Mandate> {
    return this.request<Mandate>(`/v1/mandates/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
    });
  }

  listInstallmentPlans(query: ListInstallmentPlansQuery = {}): Promise<ListInstallmentPlansResult> {
    const params = new URLSearchParams();
    if (query.status) {
      params.set('status', query.status);
    }
    if (query.apiKeyId) {
      params.set('apiKeyId', query.apiKeyId);
    }
    const qs = params.toString();
    return this.request<ListInstallmentPlansResult>(`/v1/installment-plans${qs ? `?${qs}` : ''}`);
  }

  getInstallmentPlan(id: string): Promise<InstallmentPlan> {
    return this.request<InstallmentPlan>(`/v1/installment-plans/${encodeURIComponent(id)}`);
  }

  createInstallmentPlan(
    body: CreateInstallmentPlanInput,
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<InstallmentPlan> {
    return this.request<InstallmentPlan>('/v1/installment-plans', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
  }

  createInstallmentPayment(
    id: string,
    body: CreateInstallmentPaymentInput,
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<CreateInstallmentPartialPaymentResult> {
    return this.request<CreateInstallmentPartialPaymentResult>(
      `/v1/installment-plans/${encodeURIComponent(id)}/payments`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(body),
      },
    );
  }

  cancelInstallmentPlan(id: string): Promise<InstallmentPlan> {
    return this.request<InstallmentPlan>(`/v1/installment-plans/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  expireInstallmentPlan(id: string): Promise<InstallmentPlan> {
    return this.request<InstallmentPlan>(`/v1/installment-plans/${encodeURIComponent(id)}/expire`, {
      method: 'POST',
    });
  }

  async listMicroCreditAccounts(): Promise<ListMicroCreditAccountsResult> {
    try {
      const raw = await this.request<ListMicroCreditAccountsResult | MicroCreditAccount[]>(
        '/v1/microcredits/accounts',
      );
      if (Array.isArray(raw)) {
        return { data: raw };
      }
      return { data: raw.data ?? [] };
    } catch (err) {
      if (isMissingEndpoint(err)) {
        return { data: [] };
      }
      throw err;
    }
  }

  getMicroCreditAccount(id: string): Promise<MicroCreditAccount> {
    return this.request<MicroCreditAccount>(`/v1/microcredits/accounts/${encodeURIComponent(id)}`);
  }

  createMicroCreditAccount(body: CreateMicroCreditAccountInput): Promise<MicroCreditAccount> {
    return this.request<MicroCreditAccount>('/v1/microcredits/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  createMicroCreditTopup(
    id: string,
    body: CreateMicroCreditTopupInput,
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<MicroCreditTopupResult> {
    return this.request<MicroCreditTopupResult>(
      `/v1/microcredits/accounts/${encodeURIComponent(id)}/topup`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(body),
      },
    );
  }

  debitMicroCredit(
    id: string,
    body: DebitMicroCreditInput,
    idempotencyKey: string = crypto.randomUUID(),
  ): Promise<MicroCreditDebitResult> {
    return this.request<MicroCreditDebitResult>(
      `/v1/microcredits/accounts/${encodeURIComponent(id)}/debit`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(body),
      },
    );
  }
}

function isMissingEndpoint(err: unknown): boolean {
  return err instanceof ApiClientError && (err.status === 404 || err.status === 405 || err.status === 501);
}

function normalizeReconciliationByApiKey(raw: unknown): ReconciliationByApiKeyResult {
  if (!raw || typeof raw !== 'object') {
    return { data: [] };
  }
  const record = raw as Record<string, unknown>;
  const businesses = Array.isArray(record['data'])
    ? record['data']
    : Array.isArray(record['businesses'])
      ? record['businesses']
      : Array.isArray(raw)
        ? raw
        : [];
  const rows = [...businesses];
  if (record['allBusinesses']) {
    rows.push(record['allBusinesses']);
  }
  return {
    data: rows
      .map((row) => normalizeReconciliationRow(row))
      .filter((row): row is ReconciliationByApiKeyRow => row !== null),
  };
}

function normalizeReconciliationRow(row: unknown): ReconciliationByApiKeyRow | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  const item = row as Record<string, unknown>;
  return {
    api_key_id: stringOrNull(item['api_key_id'] ?? item['apiKeyId']),
    business_name: stringOrNull(item['business_name'] ?? item['businessName']),
    label: stringOrNull(item['label'] ?? item['name']),
    prefix: stringOrNull(item['prefix'] ?? item['keyPrefix']),
    payment_count: numberOrZero(item['payment_count'] ?? item['paymentCount']),
    settled_merchant_msat: stringOrZero(
      item['settled_merchant_msat'] ?? item['settledMerchantMsat'] ?? item['merchant_sats'] ?? item['merchantSats'],
    ),
    fee_obligation_msat: stringOrZero(item['fee_obligation_msat'] ?? item['feeObligationMsat']),
    settled_fee_msat: stringOrZero(
      item['settled_fee_msat'] ?? item['settledFeeMsat'] ?? item['fee_sats'] ?? item['feeSats'],
    ),
    discrepancy_msat: stringOrZero(item['discrepancy_msat'] ?? item['discrepancyMsat']),
    status: typeof item['status'] === 'string' && item['status'].length > 0 ? item['status'] : 'CLEAN',
  };
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function stringOrZero(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return '0';
}

function numberOrZero(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function extractValidationMessages(body: ErrorEnvelope | undefined): string[] {
  const issues = body?.error.details?.['issues'];
  if (!Array.isArray(issues)) {
    return [];
  }
  return issues
    .map((issue) => {
      if (issue && typeof issue === 'object' && 'message' in issue && typeof issue.message === 'string') {
        return issue.message;
      }
      return null;
    })
    .filter((message): message is string => message !== null);
}

export function formatApiError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Unexpected error';
}

export type { LedgerEntry };