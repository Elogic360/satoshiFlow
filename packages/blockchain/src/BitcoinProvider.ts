import axios from 'axios';

export interface BitcoinProviderConfig {
  url: string;
  user: string;
  pass: string;
}

type RpcError = { code: number; message: string };
type RpcResponse<T> = { result: T; error: RpcError | null };

/**
 * Thin Bitcoin Core JSON-RPC client (lab / Phase 2 watch-only refactor target).
 * Production paths must not use getNewAddress/sendToAddress for merchant funds.
 */
export class BitcoinProvider {
  private readonly url: string;
  private readonly auth: string;

  constructor(config: BitcoinProviderConfig) {
    this.url = config.url;
    this.auth = Buffer.from(`${config.user}:${config.pass}`).toString('base64');
  }

  private async rpcCall<T>(method: string, params: unknown[] = []): Promise<T> {
    const response = await axios.post<RpcResponse<T>>(
      this.url,
      {
        jsonrpc: '1.0',
        id: 'satoshiflow',
        method,
        params,
      },
      {
        headers: {
          'Content-Type': 'text/plain',
          Authorization: `Basic ${this.auth}`,
        },
      },
    );
    if (response.data.error) {
      throw new Error(`RPC error: ${JSON.stringify(response.data.error)}`);
    }
    return response.data.result;
  }

  /** @deprecated Lab only — merchant funds must use watch-only descriptors. */
  async getNewAddress(): Promise<string> {
    return this.rpcCall<string>('getnewaddress');
  }

  async getBalance(): Promise<number> {
    return this.rpcCall<number>('getbalance');
  }

  /** @deprecated Lab funding only — never used for merchant settlement routing. */
  async sendToAddress(address: string, amount: number): Promise<string> {
    return this.rpcCall<string>('sendtoaddress', [address, amount]);
  }

  async getTransaction(txid: string): Promise<Record<string, unknown>> {
    return this.rpcCall<Record<string, unknown>>('gettransaction', [txid]);
  }

  async mineBlocks(numBlocks: number, address: string): Promise<string[]> {
    return this.rpcCall<string[]>('generatetoaddress', [numBlocks, address]);
  }

  async watchAddress(address: string): Promise<void> {
    await this.rpcCall('importaddress', [address, '', false]);
  }
}
