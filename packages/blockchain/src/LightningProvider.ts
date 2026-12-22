import axios from 'axios';
import * as fs from 'fs';
import * as https from 'https';

export interface LightningProviderConfig {
  url: string;
  macaroonHex: string;
  /** Defaults to true. Set false only for isolated local Polar/regtest. */
  tlsRejectUnauthorized?: boolean;
  /** Optional CA/self-signed LND tls.cert path. */
  tlsCertPath?: string;
  timeoutMs?: number;
}

export class LightningProvider {
  private url: string;
  private macaroon: string;
  private httpsAgent: https.Agent;
  private timeoutMs: number;

  constructor(config: LightningProviderConfig) {
    this.url = config.url;
    this.macaroon = config.macaroonHex;
    this.timeoutMs = config.timeoutMs ?? 8000;
    const rejectUnauthorized = config.tlsRejectUnauthorized !== false;
    const agentOptions: https.AgentOptions = { rejectUnauthorized };
    if (config.tlsCertPath && fs.existsSync(config.tlsCertPath)) {
      agentOptions.ca = fs.readFileSync(config.tlsCertPath);
    }
    this.httpsAgent = new https.Agent(agentOptions);
  }

  private async restCall(method: 'GET' | 'POST', endpoint: string, data?: any) {
    const response = await axios({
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

  async getInfo(): Promise<any> {
    return this.restCall('GET', '/v1/getinfo');
  }

  async getBalance(): Promise<any> {
    return this.restCall('GET', '/v1/balance/channels');
  }

  async createInvoice(valueSats: number, memo: string): Promise<any> {
    return this.restCall('POST', '/v1/invoices', { value: valueSats, memo });
  }

  async getInvoice(rHashStr: string): Promise<any> {
    return this.restCall('GET', `/v1/invoice/${rHashStr}`);
  }

  async payInvoice(paymentRequest: string): Promise<any> {
    return this.restCall('POST', '/v1/channels/transactions', { payment_request: paymentRequest });
  }
}
