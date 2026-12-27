import type { HttpClient } from '../http.js';
import type {
  CreateReconciliationRunInput,
  ReconciliationByApiKeyResponse,
  ReconciliationRun,
} from '../types.js';

export class ReconciliationResource {
  constructor(private readonly http: HttpClient) {}

  async createRun(input: CreateReconciliationRunInput = {}): Promise<ReconciliationRun> {
    return this.http.request<ReconciliationRun>({
      method: 'POST',
      path: '/v1/reconciliation/runs',
      body: input,
      idempotent: false,
    });
  }

  async getRun(id: string): Promise<ReconciliationRun> {
    return this.http.request<ReconciliationRun>({
      method: 'GET',
      path: `/v1/reconciliation/runs/${encodeURIComponent(id)}`,
    });
  }

  async byApiKey(): Promise<ReconciliationByApiKeyResponse> {
    return this.http.request<ReconciliationByApiKeyResponse>({
      method: 'GET',
      path: '/v1/reconciliation/by-api-key',
    });
  }
}
