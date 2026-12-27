import type { HttpClient } from '../http.js';
import { generateIdempotencyKey } from '../webhooks.js';
import type {
  CreateMicroCreditAccountInput,
  CreateMicroCreditTopupInput,
  DebitMicroCreditInput,
  MicroCreditAccount,
  MicroCreditDebitResult,
  MicroCreditTopupResult,
} from '../types.js';

export class MicrocreditsResource {
  constructor(private readonly http: HttpClient) {}

  async createAccount(input: CreateMicroCreditAccountInput): Promise<MicroCreditAccount> {
    return this.http.request<MicroCreditAccount>({
      method: 'POST',
      path: '/v1/microcredits/accounts',
      body: input,
      idempotent: false,
    });
  }

  async getAccount(id: string): Promise<MicroCreditAccount> {
    return this.http.request<MicroCreditAccount>({
      method: 'GET',
      path: `/v1/microcredits/accounts/${encodeURIComponent(id)}`,
    });
  }

  async listAccounts(options?: { apiKeyId?: string }): Promise<{ data: MicroCreditAccount[] }> {
    const params = new URLSearchParams();
    if (options?.apiKeyId) {
      params.set('apiKeyId', options.apiKeyId);
    }
    const qs = params.toString();
    return this.http.request<{ data: MicroCreditAccount[] }>({
      method: 'GET',
      path: `/v1/microcredits/accounts${qs ? `?${qs}` : ''}`,
    });
  }

  async createTopup(
    id: string,
    input: CreateMicroCreditTopupInput,
  ): Promise<MicroCreditTopupResult> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey ?? generateIdempotencyKey();
    return this.http.request<MicroCreditTopupResult>({
      method: 'POST',
      path: `/v1/microcredits/accounts/${encodeURIComponent(id)}/topup`,
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }

  async debit(id: string, input: DebitMicroCreditInput): Promise<MicroCreditDebitResult> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey ?? generateIdempotencyKey();
    return this.http.request<MicroCreditDebitResult>({
      method: 'POST',
      path: `/v1/microcredits/accounts/${encodeURIComponent(id)}/debit`,
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }
}
