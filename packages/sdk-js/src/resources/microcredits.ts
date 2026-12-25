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
