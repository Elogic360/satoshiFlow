import type { HttpClient } from '../http.js';
import type {
  FeeObligation,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
} from '../types.js';

export class FeeObligationsResource {
  constructor(private readonly http: HttpClient) {}

  async list(): Promise<{ data: FeeObligation[] }> {
    return this.http.request<{ data: FeeObligation[] }>({
      method: 'GET',
      path: '/v1/fee-obligations',
    });
  }

  async createSettleInvoice(
    id: string,
    input: SettleFeeObligationInput = {},
  ): Promise<SettleFeeObligationResult> {
    return this.http.request<SettleFeeObligationResult>({
      method: 'POST',
      path: `/v1/fee-obligations/${encodeURIComponent(id)}/settle-invoice`,
      body: input,
      idempotent: false,
    });
  }
}
