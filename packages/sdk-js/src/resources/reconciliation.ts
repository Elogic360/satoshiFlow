import type { HttpClient } from '../http.js';
import type { CreateReconciliationRunInput, ReconciliationRun } from '../types.js';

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
}
