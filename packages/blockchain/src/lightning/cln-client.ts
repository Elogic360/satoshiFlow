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

export interface ClnClientConfig extends LightningNodeCredentials {
  implementation: 'CLN';
  timeoutMs?: number;
  /** Optional rune id / node id for commando. */
  runeId?: string;
}

export class ClnClientError extends Error {
  readonly rpcError: { code?: number; message?: string } | undefined;

  constructor(message: string, rpcError?: { code?: number; message?: string }) {
    super(message);
    this.name = 'ClnClientError';
    this.rpcError = rpcError;
  }
}

/**
 * Core Lightning (CLN) typed adapter via JSON-RPC + least-privilege Commando runes.
 * Allowed methods: getinfo, invoice, listinvoices, decode (and optional waitinvoice).
 */
export class ClnClient {
  private readonly http: AxiosInstance;
  private idCounter = 1;

  constructor(config: ClnClientConfig) {
    assertLeastPrivilegeCredentials({
      implementation: 'CLN',
      credential: config.credential,
      ...(config.credentialLabel !== undefined
        ? { credentialLabel: config.credentialLabel }
        : {}),
      ...(config.declaredPermissions !== undefined
        ? { declaredPermissions: config.declaredPermissions }
        : {}),
    });

    const rejectUnauthorized = config.rejectUnauthorized ?? true;
    const agentOptions: https.AgentOptions = { rejectUnauthorized };
    if (config.tlsCertPem) {
      agentOptions.ca = config.tlsCertPem;
    }

    this.http = axios.create({
      baseURL: config.endpoint.replace(/\/$/, ''),
      timeout: config.timeoutMs ?? 30_000,
      httpsAgent: new https.Agent(agentOptions),
      headers: {
        Rune: config.credential,
        'Content-Type': 'application/json',
      },
      validateStatus: () => true,
    });
  }

  async getInfo(): Promise<LightningNodeInfo> {
    const data = await this.rpc<ClnGetinfoResult>('getinfo');
    return {
      pubkey: data.id,
      alias: data.alias ?? '',
      network: data.network ?? 'bitcoin',
      syncedToChain: (data.warning_bitcoind_sync ?? data.warning_lightningd_sync) === undefined,
      blockHeight: Number(data.blockheight ?? 0),
      version: data.version ?? '',
    };
  }

  async addInvoice(input: AddInvoiceInput): Promise<LightningInvoice> {
    if (input.amountSats <= 0n) {
      throw new ClnClientError('Invoice amount must be positive sats');
    }
    const expiry = input.expirySeconds ?? 3600;
    const label = input.label ?? `sf_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const amountMsat = `${input.amountSats * 1000n}msat`;

    const data = await this.rpc<ClnInvoiceResult>('invoice', {
      amount_msat: amountMsat,
      label,
      description: input.memo,
      expiry,
    });

    return {
      paymentRequest: data.bolt11,
      paymentHash: data.payment_hash.toLowerCase(),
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

  async lookupInvoice(paymentHashHex: string): Promise<LightningInvoice> {
    const hex = paymentHashHex.toLowerCase().replace(/^0x/, '');
    const data = await this.rpc<ClnListInvoicesResult>('listinvoices', {
      payment_hash: hex,
    });
    const invoice = data.invoices?.[0];
    if (!invoice) {
      throw new ClnClientError(`Invoice not found for payment_hash ${hex}`);
    }
    return mapClnInvoice(invoice);
  }

  async decodePayReq(paymentRequest: string): Promise<DecodePayReqResult> {
    // Prefer `decode` (newer) with fallback semantics via single call.
    const data = await this.rpc<ClnDecodeResult>('decode', {
      string: paymentRequest,
    });
    const amountMsat = parseMsat(data.amount_msat ?? data.msatoshi);
    return {
      paymentHash: (data.payment_hash ?? '').toLowerCase(),
      destinationPubkey: data.payee ?? data.destination ?? '',
      amountSats: amountMsat / 1000n,
      description: data.description ?? '',
      expirySeconds: Number(data.expiry ?? 0),
      timestamp: Number(data.created_at ?? data.timestamp ?? 0),
    };
  }

  async listInvoices(options?: { label?: string; paymentHash?: string }): Promise<LightningInvoice[]> {
    const params: Record<string, string> = {};
    if (options?.label) params['label'] = options.label;
    if (options?.paymentHash) params['payment_hash'] = options.paymentHash;
    const data = await this.rpc<ClnListInvoicesResult>('listinvoices', params);
    return (data.invoices ?? []).map(mapClnInvoice);
  }

  private async rpc<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    // Least-privilege: only allow the documented invoice/read methods.
    const allowed = new Set([
      'getinfo',
      'invoice',
      'listinvoices',
      'decode',
      'decodepay',
      'waitinvoice',
      'listpeerchannels',
    ]);
    if (!allowed.has(method)) {
      throw new ClnClientError(`CLN method "${method}" is not permitted by least-privilege adapter`);
    }

    const id = this.idCounter++;
    const response = await this.http.post<{
      result?: T;
      error?: { code?: number; message?: string };
      id?: number;
    }>('/', {
      jsonrpc: '2.0',
      id,
      method,
      params,
    });

    if (response.status >= 400) {
      const message =
        typeof response.data === 'object' ? JSON.stringify(response.data) : String(response.data);
      throw new ClnClientError(`CLN HTTP ${response.status} for ${method}`, {
        code: response.status,
        message,
      });
    }

    if (response.data?.error) {
      throw new ClnClientError(
        response.data.error.message ?? `CLN RPC error for ${method}`,
        response.data.error,
      );
    }

    if (response.data?.result === undefined) {
      throw new ClnClientError(`CLN RPC ${method} returned empty result`);
    }

    return response.data.result;
  }
}

function mapClnInvoice(invoice: ClnInvoiceEntry): LightningInvoice {
  const amountMsat = parseMsat(invoice.amount_msat ?? invoice.msatoshi);
  const receivedMsat = parseMsat(invoice.amount_received_msat ?? invoice.msatoshi_received);
  const state = mapClnStatus(invoice.status);

  return {
    paymentRequest: invoice.bolt11 ?? '',
    paymentHash: invoice.payment_hash.toLowerCase(),
    amountSats: amountMsat / 1000n,
    memo: invoice.description ?? invoice.label ?? '',
    expirySeconds: invoice.expires_at
      ? Math.max(0, Number(invoice.expires_at) - Math.floor(Date.now() / 1000))
      : 0,
    state,
    amountPaidSats: state === 'SETTLED' ? (receivedMsat > 0n ? receivedMsat / 1000n : amountMsat / 1000n) : null,
    settledAt: state === 'SETTLED' && invoice.paid_at ? new Date(Number(invoice.paid_at) * 1000) : null,
    destinationPubkey: null,
    creationDate: null,
  };
}

function mapClnStatus(status: string | undefined): LightningInvoiceState {
  switch ((status ?? '').toLowerCase()) {
    case 'paid':
      return 'SETTLED';
    case 'unpaid':
      return 'OPEN';
    case 'expired':
      return 'EXPIRED';
    default:
      return 'UNKNOWN';
  }
}

function parseMsat(value: string | number | undefined): bigint {
  if (value === undefined || value === null) return 0n;
  const raw = String(value).replace(/msat$/i, '').trim();
  if (!raw) return 0n;
  return BigInt(raw);
}

interface ClnGetinfoResult {
  id: string;
  alias?: string;
  network?: string;
  blockheight?: number;
  version?: string;
  warning_bitcoind_sync?: string;
  warning_lightningd_sync?: string;
}

interface ClnInvoiceResult {
  bolt11: string;
  payment_hash: string;
  payment_secret?: string;
  expires_at?: number;
}

interface ClnInvoiceEntry {
  label?: string;
  description?: string;
  payment_hash: string;
  bolt11?: string;
  status?: string;
  amount_msat?: string | number;
  msatoshi?: string | number;
  amount_received_msat?: string | number;
  msatoshi_received?: string | number;
  expires_at?: number;
  paid_at?: number;
}

interface ClnListInvoicesResult {
  invoices?: ClnInvoiceEntry[];
}

interface ClnDecodeResult {
  payment_hash?: string;
  payee?: string;
  destination?: string;
  amount_msat?: string | number;
  msatoshi?: string | number;
  description?: string;
  expiry?: number;
  created_at?: number;
  timestamp?: number;
}
