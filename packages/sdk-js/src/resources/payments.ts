import type { HttpClient } from '../http.js';
import { generateIdempotencyKey } from '../webhooks.js';
import type {
  BitcoinPayToManyResponse,
  CancelPaymentResult,
  CreatePaymentInput,
  LightningPaymentDetails,
  ListPaymentsResult,
  PaymentResponse,
  PaymentStatus,
  VerifyPsbtInput,
  VerifyPsbtResponse,
} from '../types.js';

export class PaymentsResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreatePaymentInput): Promise<PaymentResponse> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey ?? generateIdempotencyKey();
    return this.http.request<PaymentResponse>({
      method: 'POST',
      path: '/v1/payments',
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }

  async get(id: string): Promise<PaymentResponse> {
    return this.http.request<PaymentResponse>({
      method: 'GET',
      path: `/v1/payments/${encodeURIComponent(id)}`,
    });
  }

  async list(options?: {
    cursor?: string;
    limit?: number;
    status?: PaymentStatus;
    apiKeyId?: string;
  }): Promise<ListPaymentsResult> {
    const params = new URLSearchParams();
    if (options?.cursor) params.set('cursor', options.cursor);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.status) params.set('status', options.status);
    if (options?.apiKeyId) params.set('apiKeyId', options.apiKeyId);
    const qs = params.toString();
    return this.http.request<ListPaymentsResult>({
      method: 'GET',
      path: `/v1/payments${qs ? `?${qs}` : ''}`,
    });
  }

  async cancel(id: string): Promise<CancelPaymentResult> {
    return this.http.request<CancelPaymentResult>({
      method: 'POST',
      path: `/v1/payments/${encodeURIComponent(id)}/cancel`,
      idempotent: false,
    });
  }

  async getBitcoinPayToMany(id: string): Promise<BitcoinPayToManyResponse> {
    return this.http.request<BitcoinPayToManyResponse>({
      method: 'GET',
      path: `/v1/payments/${encodeURIComponent(id)}/bitcoin/pay-to-many`,
    });
  }

  async verifyBitcoinPsbt(id: string, input: VerifyPsbtInput): Promise<VerifyPsbtResponse> {
    return this.http.request<VerifyPsbtResponse>({
      method: 'POST',
      path: `/v1/payments/${encodeURIComponent(id)}/bitcoin/verify-psbt`,
      body: input,
      idempotent: false,
    });
  }

  async getLightning(id: string): Promise<LightningPaymentDetails> {
    return this.http.request<LightningPaymentDetails>({
      method: 'GET',
      path: `/v1/payments/${encodeURIComponent(id)}/lightning`,
    });
  }
}
