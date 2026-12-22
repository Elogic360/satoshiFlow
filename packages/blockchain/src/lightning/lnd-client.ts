import axios, { type AxiosInstance } from 'axios';
import * as https from 'node:https';
import { assertLeastPrivilegeCredentials } from './credential-guard.js';
import type {
  AddInvoiceInput,
  DecodePayReqResult,
  LightningInvoice,
  LightningInvoiceState,
  LightningNodeCredentials,
  LightningNodeInfo,
} from './types.js';

export interface LndClientConfig extends LightningNodeCredentials {
  implementation: 'LND';
  timeoutMs?: number;
}

export class LndClientError extends Error {
  readonly status: number | undefined;
  readonly body: unknown;

  constructor(message: string, status?: number, body?: unknown) {
    super(message);
    this.name = 'LndClientError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Strongly typed LND REST client.
 * TLS: rejectUnauthorized=true by default; supports explicit PEM CA pinning.
 * Auth: Grpc-Metadata-macaroon header with hex-encoded macaroon.
 */
export class LndClient {
  private readonly http: AxiosInstance;
  private readonly baseUrl: string;

  constructor(config: LndClientConfig) {
    assertLeastPrivilegeCredentials({
      implementation: 'LND',
      credential: config.credential,
      ...(config.credentialLabel !== undefined
        ? { credentialLabel: config.credentialLabel }
        : {}),
      ...(config.declaredPermissions !== undefined
        ? { declaredPermissions: config.declaredPermissions }
        : {}),
    });

    this.baseUrl = config.endpoint.replace(/\/$/, '');
    const rejectUnauthorized = config.rejectUnauthorized ?? true;
    const agentOptions: https.AgentOptions = { rejectUnauthorized };
    if (config.tlsCertPem) {
      agentOptions.ca = config.tlsCertPem;
      // When pinning an explicit PEM, still verify the chain against it.
      agentOptions.rejectUnauthorized = rejectUnauthorized;
    }

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: config.timeoutMs ?? 30_000,
      httpsAgent: new https.Agent(agentOptions),
      headers: {
        'Grpc-Metadata-macaroon': normalizeMacaroonHex(config.credential),
      },
      validateStatus: () => true,
    });
  }

  async getInfo(): Promise<LightningNodeInfo> {
    const data = await this.request<LndGetInfoResponse>('GET', '/v1/getinfo');
    return {
      pubkey: data.identity_pubkey,
      alias: data.alias ?? '',
      network: inferNetwork(data),
      syncedToChain: Boolean(data.synced_to_chain),
      blockHeight: Number(data.block_height ?? 0),
      version: data.version ?? '',
    };
  }

  async addInvoice(input: AddInvoiceInput): Promise<LightningInvoice> {
    if (input.amountSats <= 0n) {
      throw new LndClientError('Invoice amount must be positive sats');
    }
    const expiry = input.expirySeconds ?? 3600;
    const data = await this.request<LndAddInvoiceResponse>('POST', '/v1/invoices', {
      value: input.amountSats.toString(),
      memo: input.memo,
      expiry: String(expiry),
    });

    const paymentHash = base64ToHex(data.r_hash);
    return {
      paymentRequest: data.payment_request,
      paymentHash,
      amountSats: input.amountSats,
      memo: input.memo,
      expirySeconds: expiry,
      state: 'OPEN',
      amountPaidSats: null,
      settledAt: null,
      destinationPubkey: null,
      creationDate: new Date(),
    };
  }

  /** Lookup by hex-encoded r_hash (payment hash). */
  async lookupInvoice(rHashHex: string): Promise<LightningInvoice> {
    const hex = rHashHex.toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{64}$/.test(hex)) {
      throw new LndClientError(`Invalid r_hash hex: expected 64 hex chars`);
    }
    const data = await this.request<LndInvoiceResponse>('GET', `/v1/invoice/${hex}`);
    return mapLndInvoice(data);
  }

  async decodePayReq(paymentRequest: string): Promise<DecodePayReqResult> {
    const data = await this.request<LndPayReqResponse>(
      'GET',
      `/v1/payreq/${encodeURIComponent(paymentRequest)}`,
    );
    return {
      paymentHash: data.payment_hash,
      destinationPubkey: data.destination,
      amountSats: BigInt(data.num_satoshis ?? '0'),
      description: data.description ?? '',
      expirySeconds: Number(data.expiry ?? 0),
      timestamp: Number(data.timestamp ?? 0),
    };
  }

  async listInvoices(options?: {
    pendingOnly?: boolean;
    indexOffset?: number;
    numMaxInvoices?: number;
  }): Promise<LightningInvoice[]> {
    const params = new URLSearchParams();
    if (options?.pendingOnly !== undefined) {
      params.set('pending_only', String(options.pendingOnly));
    }
    if (options?.indexOffset !== undefined) {
      params.set('index_offset', String(options.indexOffset));
    }
    if (options?.numMaxInvoices !== undefined) {
      params.set('num_max_invoices', String(options.numMaxInvoices));
    }
    const qs = params.toString();
    const path = qs.length > 0 ? `/v1/invoices?${qs}` : '/v1/invoices';
    const data = await this.request<LndListInvoicesResponse>('GET', path);
    return (data.invoices ?? []).map(mapLndInvoice);
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await this.http.request<T & { message?: string; code?: number }>({
      method,
      url: path,
      data: body,
    });
    if (response.status >= 400) {
      const message =
        (typeof response.data === 'object' &&
          response.data &&
          'message' in response.data &&
          typeof response.data.message === 'string' &&
          response.data.message) ||
        `LND REST ${method} ${path} failed with HTTP ${response.status}`;
      throw new LndClientError(message, response.status, response.data);
    }
    return response.data as T;
  }
}

function normalizeMacaroonHex(credential: string): string {
  const trimmed = credential.trim();
  // Already hex
  if (/^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length % 2 === 0) {
    return trimmed.toLowerCase();
  }
  // Base64 macaroon bytes → hex
  try {
    return Buffer.from(trimmed, 'base64').toString('hex');
  } catch {
    return trimmed;
  }
}

export function base64ToHex(value: string): string {
  // LND may return hex already in some proxies; accept both.
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return value.toLowerCase();
  }
  return Buffer.from(value, 'base64').toString('hex');
}

function mapLndInvoice(data: LndInvoiceResponse): LightningInvoice {
  const paymentHash = data.r_hash
    ? base64ToHex(data.r_hash)
    : (data.r_hash_str ?? '').toLowerCase();
  const state = mapLndState(data.state, data.settled);
  const amountSats = BigInt(data.value ?? data.value_sat ?? '0');
  const amountPaidSats =
    data.amt_paid_sat !== undefined && data.amt_paid_sat !== ''
      ? BigInt(data.amt_paid_sat)
      : state === 'SETTLED'
        ? amountSats
        : null;

  return {
    paymentRequest: data.payment_request ?? '',
    paymentHash,
    amountSats,
    memo: data.memo ?? '',
    expirySeconds: Number(data.expiry ?? 0),
    state,
    amountPaidSats,
    settledAt:
      state === 'SETTLED' && data.settle_date
        ? new Date(Number(data.settle_date) * 1000)
        : null,
    destinationPubkey: null,
    creationDate: data.creation_date
      ? new Date(Number(data.creation_date) * 1000)
      : null,
  };
}

function mapLndState(
  state: string | undefined,
  settled: boolean | undefined,
): LightningInvoiceState {
  if (settled === true || state === 'SETTLED') return 'SETTLED';
  if (state === 'CANCELED') return 'CANCELED';
  if (state === 'ACCEPTED') return 'ACCEPTED';
  if (state === 'OPEN') return 'OPEN';
  return 'UNKNOWN';
}

function inferNetwork(info: LndGetInfoResponse): string {
  const chains = info.chains ?? [];
  const network = chains[0]?.network;
  if (network) return network;
  if (info.testnet) return 'testnet';
  return 'mainnet';
}

interface LndGetInfoResponse {
  identity_pubkey: string;
  alias?: string;
  version?: string;
  block_height?: number | string;
  synced_to_chain?: boolean;
  testnet?: boolean;
  chains?: Array<{ chain?: string; network?: string }>;
}

interface LndAddInvoiceResponse {
  r_hash: string;
  payment_request: string;
  add_index?: string;
  payment_addr?: string;
}

interface LndInvoiceResponse {
  memo?: string;
  r_hash?: string;
  r_hash_str?: string;
  payment_request?: string;
  value?: string;
  value_sat?: string;
  settled?: boolean;
  state?: string;
  amt_paid_sat?: string;
  creation_date?: string;
  settle_date?: string;
  expiry?: string;
}

interface LndListInvoicesResponse {
  invoices?: LndInvoiceResponse[];
  last_index_offset?: string;
  first_index_offset?: string;
}

interface LndPayReqResponse {
  destination: string;
  payment_hash: string;
  num_satoshis?: string;
  description?: string;
  expiry?: string;
  timestamp?: string;
}
