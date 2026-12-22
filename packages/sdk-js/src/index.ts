import type { FeeMode, LightningFeeStrategy, PaymentRail, PaymentStatus } from '@satoshiflow/contracts';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SatoshiFlowClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface CreatePaymentInput {
  amount?: string;
  amountSats?: string;
  currency?: string;
  storeId?: string;
  railPreference?: PaymentRail;
  feeMode?: FeeMode;
  lightningFeeStrategy?: LightningFeeStrategy;
  externalOrderId?: string;
  metadata?: Record<string, unknown>;
  walletSupportsMultiOutput?: boolean;
  idempotencyKey: string;
}

export interface PaymentResponse {
  id: string;
  status: PaymentStatus;
  rail: PaymentRail;
  fee_mode: FeeMode;
  lightning_fee_strategy: LightningFeeStrategy;
  fee_details: Record<string, unknown>;
  payment_methods: Record<string, unknown>;
  checkout_url: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListPaymentsResult {
  data: PaymentResponse[];
  next_cursor: string | null;
}

export class SatoshiFlowApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'SatoshiFlowApiError';
  }
}

/**
 * Public TypeScript SDK — consumes ONLY the public REST API.
 * Must not import packages/database or internal server modules.
 */
export class SatoshiFlowClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SatoshiFlowClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createPayment(input: CreatePaymentInput): Promise<PaymentResponse> {
    const { idempotencyKey, ...body } = input;
    return this.request<PaymentResponse>('POST', '/v1/payments', {
      body,
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  async getPayment(id: string): Promise<PaymentResponse> {
    return this.request<PaymentResponse>('GET', `/v1/payments/${encodeURIComponent(id)}`);
  }

  async listPayments(options?: {
    cursor?: string;
    limit?: number;
    status?: PaymentStatus;
  }): Promise<ListPaymentsResult> {
    const params = new URLSearchParams();
    if (options?.cursor) params.set('cursor', options.cursor);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.status) params.set('status', options.status);
    const qs = params.toString();
    return this.request<ListPaymentsResult>('GET', `/v1/payments${qs ? `?${qs}` : ''}`);
  }

  async cancelPayment(id: string): Promise<{
    id: string;
    status: PaymentStatus;
    previous_status: PaymentStatus;
  }> {
    return this.request('POST', `/v1/payments/${encodeURIComponent(id)}/cancel`);
  }

  /**
   * Verify X-SatoshiFlow-Signature: t=<unix>,v1=<hex>
   * HMAC_SHA256(secret, `${t}.${rawBody}`) within replay window (default 300s).
   */
  static verifyWebhookSignature(
    secret: string,
    rawBody: string,
    signatureHeader: string,
    options?: { nowSeconds?: number; replayWindowSeconds?: number },
  ): boolean {
    const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
    const window = options?.replayWindowSeconds ?? 300;
    const match = /^t=(\d+),v1=([0-9a-fA-F]+)$/.exec(signatureHeader.trim());
    if (!match) {
      return false;
    }
    const timestamp = Number(match[1]);
    const provided = match[2]!;
    if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > window) {
      return false;
    }
    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
    const a = Buffer.from(provided.toLowerCase());
    const b = Buffer.from(expected.toLowerCase());
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Instance convenience wrapper. */
  verifyWebhookSignature(
    secret: string,
    rawBody: string,
    signatureHeader: string,
    options?: { nowSeconds?: number; replayWindowSeconds?: number },
  ): boolean {
    return SatoshiFlowClient.verifyWebhookSignature(secret, rawBody, signatureHeader, options);
  }

  private async request<T>(
    method: string,
    path: string,
    options?: { body?: unknown; headers?: Record<string, string> },
  ): Promise<T> {
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
        ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options?.headers ?? {}),
      },
    };
    if (options?.body !== undefined) {
      init.body = JSON.stringify(options.body);
    }
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, init);
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!response.ok) {
      throw new SatoshiFlowApiError(`SatoshiFlow API ${method} ${path} failed`, response.status, parsed);
    }
    return parsed as T;
  }
}
