import type { HttpClient } from '../http.js';
import { generateIdempotencyKey } from '../webhooks.js';
import type {
  CreateSubscriptionInput,
  ListSubscriptionsResult,
  RenewSubscriptionInput,
  RenewSubscriptionResult,
  Subscription,
  SubscriptionStatus,
} from '../types.js';

export class SubscriptionsResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreateSubscriptionInput): Promise<Subscription> {
    return this.http.request<Subscription>({
      method: 'POST',
      path: '/v1/subscriptions',
      body: input,
      idempotent: false,
    });
  }

  async get(id: string): Promise<Subscription> {
    return this.http.request<Subscription>({
      method: 'GET',
      path: `/v1/subscriptions/${encodeURIComponent(id)}`,
    });
  }

  async list(options?: {
    status?: SubscriptionStatus;
    apiKeyId?: string;
  }): Promise<ListSubscriptionsResult> {
    const params = new URLSearchParams();
    if (options?.status) {
      params.set('status', options.status);
    }
    if (options?.apiKeyId) {
      params.set('apiKeyId', options.apiKeyId);
    }
    const qs = params.toString();
    return this.http.request<ListSubscriptionsResult>({
      method: 'GET',
      path: `/v1/subscriptions${qs ? `?${qs}` : ''}`,
    });
  }

  async pause(id: string): Promise<Subscription> {
    return this.http.request<Subscription>({
      method: 'POST',
      path: `/v1/subscriptions/${encodeURIComponent(id)}/pause`,
      idempotent: false,
    });
  }

  async resume(id: string): Promise<Subscription> {
    return this.http.request<Subscription>({
      method: 'POST',
      path: `/v1/subscriptions/${encodeURIComponent(id)}/resume`,
      idempotent: false,
    });
  }

  async cancel(id: string): Promise<Subscription> {
    return this.http.request<Subscription>({
      method: 'POST',
      path: `/v1/subscriptions/${encodeURIComponent(id)}/cancel`,
      idempotent: false,
    });
  }

  async renew(id: string, input?: RenewSubscriptionInput): Promise<RenewSubscriptionResult> {
    const { idempotencyKey, preview, ...rest } = input ?? {};
    const key = idempotencyKey ?? generateIdempotencyKey();
    const body =
      preview !== undefined || Object.keys(rest).length > 0
        ? { ...(preview !== undefined ? { preview } : {}), ...rest }
        : undefined;
    return this.http.request<RenewSubscriptionResult>({
      method: 'POST',
      path: `/v1/subscriptions/${encodeURIComponent(id)}/renew`,
      body,
      headers: { 'Idempotency-Key': key },
      idempotent: true,
    });
  }
}