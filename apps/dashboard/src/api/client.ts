import type {
  ApiKeyCreated,
  ApiKeyPublic,
  AuthSessionResponse,
  CancelPaymentResult,
  CreateApiKeyRequest,
  CreateReconciliationRunInput,
  CreateWebhookEndpointInput,
  ErrorEnvelope,
  FeeObligation,
  LedgerEntry,
  LightningPaymentDetails,
  ListLedgerEntriesResult,
  ListLedgerQuery,
  ListPaymentsQuery,
  ListPaymentsResult,
  LoginRequest,
  MerchantWalletConfig,
  OnchainWalletConfigRequest,
  LightningWalletConfigRequest,
  OpenApiDocument,
  PaymentResponse,
  ReconciliationRun,
  RegisterMerchantRequest,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
  TokenPair,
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
    const qs = params.toString();
    return this.request<ListLedgerEntriesResult>(`/v1/ledger/entries${qs ? `?${qs}` : ''}`);
  }

  listFeeObligations(): Promise<{ data: FeeObligation[] }> {
    return this.request<{ data: FeeObligation[] }>('/v1/fee-obligations');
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