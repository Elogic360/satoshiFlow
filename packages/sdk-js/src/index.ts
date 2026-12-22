import type { PaymentStatus } from '@satoshiflow/contracts';

export interface SatoshiFlowClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface PaymentSummary {
  id: string;
  status: PaymentStatus;
}

/**
 * Minimal public API client scaffold.
 * Must not import database, macaroons, or RPC clients.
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

  async getPayment(id: string): Promise<PaymentSummary> {
    const response = await this.fetchImpl(`${this.baseUrl}/v1/payments/${id}`, {
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`getPayment failed: ${response.status}`);
    }
    return (await response.json()) as PaymentSummary;
  }
}
