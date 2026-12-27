import type { HttpClient } from '../http.js';
import { generateIdempotencyKey } from '../webhooks.js';
import type {
  CreateInstallmentPartialPaymentResult,
  CreateInstallmentPaymentInput,
  CreateInstallmentPlanInput,
  InstallmentPlan,
  InstallmentPlanStatus,
  ListInstallmentPlansResult,
  RecordInstallmentSettlementInput,
} from '../types.js';

export class InstallmentPlansResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreateInstallmentPlanInput): Promise<InstallmentPlan> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey ?? generateIdempotencyKey();
    return this.http.request<InstallmentPlan>({
      method: 'POST',
      path: '/v1/installment-plans',
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }

  async get(id: string): Promise<InstallmentPlan> {
    return this.http.request<InstallmentPlan>({
      method: 'GET',
      path: `/v1/installment-plans/${encodeURIComponent(id)}`,
    });
  }

  async list(options?: {
    status?: InstallmentPlanStatus;
    apiKeyId?: string;
  }): Promise<ListInstallmentPlansResult> {
    const params = new URLSearchParams();
    if (options?.status) {
      params.set('status', options.status);
    }
    if (options?.apiKeyId) {
      params.set('apiKeyId', options.apiKeyId);
    }
    const qs = params.toString();
    return this.http.request<ListInstallmentPlansResult>({
      method: 'GET',
      path: `/v1/installment-plans${qs ? `?${qs}` : ''}`,
    });
  }

  async createPayment(
    id: string,
    input: CreateInstallmentPaymentInput,
  ): Promise<CreateInstallmentPartialPaymentResult> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey ?? generateIdempotencyKey();
    return this.http.request<CreateInstallmentPartialPaymentResult>({
      method: 'POST',
      path: `/v1/installment-plans/${encodeURIComponent(id)}/payments`,
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }

  async settle(id: string, input: RecordInstallmentSettlementInput): Promise<InstallmentPlan> {
    return this.http.request<InstallmentPlan>({
      method: 'POST',
      path: `/v1/installment-plans/${encodeURIComponent(id)}/settle`,
      body: input,
      idempotent: false,
    });
  }

  async cancel(id: string): Promise<InstallmentPlan> {
    return this.http.request<InstallmentPlan>({
      method: 'POST',
      path: `/v1/installment-plans/${encodeURIComponent(id)}/cancel`,
      idempotent: false,
    });
  }

  async expire(id: string): Promise<InstallmentPlan> {
    return this.http.request<InstallmentPlan>({
      method: 'POST',
      path: `/v1/installment-plans/${encodeURIComponent(id)}/expire`,
      idempotent: false,
    });
  }
}