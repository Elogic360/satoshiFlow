import type { HttpClient } from '../http.js';
import type {
  BillingPlan,
  CreateBillingPlanInput,
  ListBillingPlansResult,
  UpdateBillingPlanInput,
} from '../types.js';

export class PlansResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreateBillingPlanInput): Promise<BillingPlan> {
    return this.http.request<BillingPlan>({
      method: 'POST',
      path: '/v1/plans',
      body: input,
      idempotent: false,
    });
  }

  async get(id: string): Promise<BillingPlan> {
    return this.http.request<BillingPlan>({
      method: 'GET',
      path: `/v1/plans/${encodeURIComponent(id)}`,
    });
  }

  async list(options?: { activeOnly?: boolean }): Promise<ListBillingPlansResult> {
    const params = new URLSearchParams();
    if (options?.activeOnly) {
      params.set('active', 'true');
    }
    const qs = params.toString();
    return this.http.request<ListBillingPlansResult>({
      method: 'GET',
      path: `/v1/plans${qs ? `?${qs}` : ''}`,
    });
  }

  async update(id: string, input: UpdateBillingPlanInput): Promise<BillingPlan> {
    return this.http.request<BillingPlan>({
      method: 'PATCH',
      path: `/v1/plans/${encodeURIComponent(id)}`,
      body: input,
      idempotent: false,
    });
  }

  async delete(id: string): Promise<void> {
    await this.http.request<void>({
      method: 'DELETE',
      path: `/v1/plans/${encodeURIComponent(id)}`,
      idempotent: false,
    });
  }
}