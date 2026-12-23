import axios from 'axios';
import * as fs from 'node:fs';
import * as https from 'node:https';

export interface LightningProviderConfig {
  url: string;
  macaroonHex: string;
  /** Defaults to true. Lab regtest may set false when using self-signed certs. */
  rejectUnauthorized?: boolean;
  /** Optional CA / self-signed LND tls.cert path (honors LND_TLS_CERT_PATH). */
  tlsCertPath?: string;
  /** Request timeout in ms; defaults to 8000. */
  timeoutMs?: number;
}

/**
 * Thin LND REST client. Prefer least-privilege invoice macaroons.
 * Platform services must not call payInvoice for merchant sale routing.
 */
export class LightningProvider {
  private readonly url: string;
  private readonly macaroon: string;
  private readonly httpsAgent: https.Agent;
  private readonly timeoutMs: number;

  constructor(config: LightningProviderConfig) {
    this.url = config.url.replace(/\/$/, '');
    this.macaroon = config.macaroonHex;
    this.timeoutMs = config.timeoutMs ?? 8000;
    const rejectUnauthorized = config.rejectUnauthorized ?? true;
    const agentOptions: https.AgentOptions = { rejectUnauthorized };
    if (config.tlsCertPath && fs.existsSync(config.tlsCertPath)) {
      agentOptions.ca = fs.readFileSync(config.tlsCertPath);
    }
    this.httpsAgent = new https.Agent(agentOptions);
  }

  private async restCall<T>(method: 'GET' | 'POST', endpoint: string, data?: unknown): Promise<T> {
    const response = await axios.request<T>({
      method,
      url: `${this.url}${endpoint}`,
      data,
      timeout: this.timeoutMs,
      headers: {
        'Grpc-Metadata-macaroon': this.macaroon,
      },
      httpsAgent: this.httpsAgent,
    });
    return response.data;
  }

  async getInfo(): Promise<Record<string, unknown>> {
    return this.restCall('GET', '/v1/getinfo');
  }

  async getBalance(): Promise<Record<string, unknown>> {
    return this.restCall('GET', '/v1/balance/channels');
  }

  async createInvoice(valueSats: number, memo: string): Promise<Record<string, unknown>> {
    return this.restCall('POST', '/v1/invoices', { value: valueSats, memo });
  }

  async getInvoice(rHashStr: string): Promise<Record<string, unknown>> {
    return this.restCall('GET', `/v1/invoice/${rHashStr}`);
  }

  /** @deprecated Lab only — not for merchant sale settlement routing. */
  async payInvoice(paymentRequest: string): Promise<Record<string, unknown>> {
    return this.restCall('POST', '/v1/channels/transactions', {
      payment_request: paymentRequest,
    });
  }
}
