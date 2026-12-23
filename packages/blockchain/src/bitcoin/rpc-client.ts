import type {
  AnalyzePsbtResult,
  BitcoinRpcConfig,
  BlockchainInfo,
  DecodedPsbt,
  DecodedRawTransaction,
  DescriptorInfo,
  ImportDescriptorRequest,
  ImportDescriptorResult,
  MempoolEntry,
  TxOut,
  WalletCreateFundedPsbtResult,
} from './types.js';

export class BitcoinRpcError extends Error {
  readonly code: number;
  readonly rpcMethod: string;

  constructor(method: string, code: number, message: string) {
    super(`Bitcoin RPC ${method} failed (${code}): ${message}`);
    this.name = 'BitcoinRpcError';
    this.code = code;
    this.rpcMethod = method;
  }
}

type JsonRpcResponse<T> = {
  result: T;
  error: { code: number; message: string } | null;
  id: string | number;
};

/**
 * Strongly typed Bitcoin Core JSON-RPC client.
 * Supports `/wallet/<name>` endpoints, Basic auth, and request timeouts.
 */
export class BitcoinRpcClient {
  private readonly baseUrl: string;
  private readonly user: string;
  private readonly password: string;
  private readonly authHeader: string;
  private readonly wallet: string | undefined;
  private readonly timeoutMs: number;
  private idCounter = 0;

  constructor(config: BitcoinRpcConfig) {
    this.baseUrl = config.url.replace(/\/$/, '');
    this.user = config.user;
    this.password = config.password;
    this.authHeader = `Basic ${Buffer.from(`${config.user}:${config.password}`).toString('base64')}`;
    this.wallet = config.wallet;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  /** Return a client scoped to `/wallet/<walletName>`. */
  withWallet(walletName: string): BitcoinRpcClient {
    return new BitcoinRpcClient({
      url: this.baseUrl,
      user: this.user,
      password: this.password,
      wallet: walletName,
      timeoutMs: this.timeoutMs,
    });
  }

  private endpoint(): string {
    if (this.wallet !== undefined && this.wallet.length > 0) {
      return `${this.baseUrl}/wallet/${encodeURIComponent(this.wallet)}`;
    }
    return this.baseUrl;
  }

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const id = ++this.idCounter;

    try {
      const response = await fetch(this.endpoint(), {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          Authorization: this.authHeader,
        },
        body: JSON.stringify({
          jsonrpc: '1.0',
          id,
          method,
          params,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new BitcoinRpcError(
          method,
          response.status,
          `HTTP ${response.status} ${response.statusText}`,
        );
      }

      const payload = (await response.json()) as JsonRpcResponse<T>;
      if (payload.error) {
        throw new BitcoinRpcError(method, payload.error.code, payload.error.message);
      }
      return payload.result;
    } catch (error) {
      if (error instanceof BitcoinRpcError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new BitcoinRpcError(method, -1, `Request timed out after ${this.timeoutMs}ms`);
      }
      throw new BitcoinRpcError(
        method,
        -1,
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      clearTimeout(timer);
    }
  }

  getblockchaininfo(): Promise<BlockchainInfo> {
    return this.call<BlockchainInfo>('getblockchaininfo');
  }

  getblockhash(height: number): Promise<string> {
    return this.call<string>('getblockhash', [height]);
  }

  getblock(blockhash: string, verbosity: 0 | 1 | 2 = 1): Promise<Record<string, unknown>> {
    return this.call<Record<string, unknown>>('getblock', [blockhash, verbosity]);
  }

  getrawtransaction(txid: string, verbose: boolean = true): Promise<DecodedRawTransaction | string> {
    return this.call<DecodedRawTransaction | string>('getrawtransaction', [txid, verbose]);
  }

  async getRawTransactionVerbose(txid: string): Promise<DecodedRawTransaction> {
    const result = await this.getrawtransaction(txid, true);
    if (typeof result === 'string') {
      throw new BitcoinRpcError('getrawtransaction', -1, 'Expected verbose transaction object');
    }
    return result;
  }

  gettxout(txid: string, n: number, includeMempool: boolean = true): Promise<TxOut | null> {
    return this.call<TxOut | null>('gettxout', [txid, n, includeMempool]);
  }

  deriveaddresses(descriptor: string, range?: [number, number] | number): Promise<string[]> {
    const params: unknown[] = range === undefined ? [descriptor] : [descriptor, range];
    return this.call<string[]>('deriveaddresses', params);
  }

  getdescriptorinfo(descriptor: string): Promise<DescriptorInfo> {
    return this.call<DescriptorInfo>('getdescriptorinfo', [descriptor]);
  }

  importdescriptors(requests: ImportDescriptorRequest[]): Promise<ImportDescriptorResult[]> {
    return this.call<ImportDescriptorResult[]>('importdescriptors', [requests]);
  }

  walletcreatefundedpsbt(
    inputs: unknown[],
    outputs: Record<string, number | string> | Array<Record<string, number | string>>,
    locktime = 0,
    options: Record<string, unknown> = {},
  ): Promise<WalletCreateFundedPsbtResult> {
    return this.call<WalletCreateFundedPsbtResult>('walletcreatefundedpsbt', [
      inputs,
      outputs,
      locktime,
      options,
    ]);
  }

  decodepsbt(psbtBase64: string): Promise<DecodedPsbt> {
    return this.call<DecodedPsbt>('decodepsbt', [psbtBase64]);
  }

  analyzepsbt(psbtBase64: string): Promise<AnalyzePsbtResult> {
    return this.call<AnalyzePsbtResult>('analyzepsbt', [psbtBase64]);
  }

  sendrawtransaction(hex: string, maxFeeRate?: number): Promise<string> {
    const params: unknown[] = maxFeeRate === undefined ? [hex] : [hex, maxFeeRate];
    return this.call<string>('sendrawtransaction', params);
  }

  getmempoolentry(txid: string): Promise<MempoolEntry> {
    return this.call<MempoolEntry>('getmempoolentry', [txid]);
  }

  /** Lab/regtest helpers — never used for merchant settlement routing. */
  createwallet(
    name: string,
    disablePrivateKeys = false,
    blank = false,
    passphrase = '',
    avoidReuse = false,
    descriptors = true,
    loadOnStartup = true,
  ): Promise<Record<string, unknown>> {
    return this.call<Record<string, unknown>>('createwallet', [
      name,
      disablePrivateKeys,
      blank,
      passphrase,
      avoidReuse,
      descriptors,
      loadOnStartup,
    ]);
  }

  loadwallet(name: string): Promise<Record<string, unknown>> {
    return this.call<Record<string, unknown>>('loadwallet', [name]);
  }

  getnewaddress(label = '', addressType?: string): Promise<string> {
    const params: unknown[] = addressType === undefined ? [label] : [label, addressType];
    return this.call<string>('getnewaddress', params);
  }

  sendmany(
    dummy: string,
    amounts: Record<string, number | string>,
    minconf = 1,
    comment = '',
    subtractFeeFrom: string[] = [],
    replaceable = true,
  ): Promise<string> {
    return this.call<string>('sendmany', [
      dummy,
      amounts,
      minconf,
      comment,
      subtractFeeFrom,
      replaceable,
    ]);
  }

  generatetoaddress(nblocks: number, address: string): Promise<string[]> {
    return this.call<string[]>('generatetoaddress', [nblocks, address]);
  }

  finalizepsbt(
    psbtBase64: string,
    extract = true,
  ): Promise<{ psbt?: string; hex?: string; complete: boolean }> {
    return this.call<{ psbt?: string; hex?: string; complete: boolean }>('finalizepsbt', [
      psbtBase64,
      extract,
    ]);
  }

  walletprocesspsbt(
    psbtBase64: string,
    sign = true,
  ): Promise<{
    psbt: string;
    complete: boolean;
  }> {
    return this.call<{ psbt: string; complete: boolean }>('walletprocesspsbt', [psbtBase64, sign]);
  }
}
