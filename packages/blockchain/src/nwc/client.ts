import { checkNwcMandateBudget } from './budget.js';
import { parseNwcUri, redactNwcSecrets } from './parse-uri.js';
import type {
  NwcBudgetCheckInput,
  NwcClient,
  NwcConnectionParams,
  NwcPayInvoiceInput,
  NwcPayInvoiceResult,
} from './types.js';

export type NwcTransport = (input: {
  connection: NwcConnectionParams;
  invoice: string;
  amountMsat?: bigint;
}) => Promise<NwcPayInvoiceResult>;

export interface NwcClientOptions {
  /** Resolve vault ref → URI (or encrypted material). Must not log secrets. */
  resolveSecret: (secretRef: string) => Promise<string>;
  /** Optional real transport; default fails closed as wallet offline. */
  transport?: NwcTransport;
  /**
   * Lab/test injection only. When set, bypasses transport.
   * Forbidden when allowSimulatedSuccess is false (production).
   */
  injectResult?: NwcPayInvoiceResult | ((input: NwcPayInvoiceInput) => NwcPayInvoiceResult);
  /** Must be false in production / testnet / mainnet. */
  allowSimulatedSuccess?: boolean;
  deploymentEnvironment?: string;
}

function isProductionLike(env: string | undefined): boolean {
  if (!env) return false;
  const e = env.toLowerCase();
  return e === 'production' || e === 'mainnet' || e === 'testnet';
}

/**
 * NWC (NIP-47) client with local budget pre-flight.
 * Never fakes success when allowSimulatedSuccess is false.
 */
export class NwcWalletClient implements NwcClient {
  private readonly resolveSecret: NwcClientOptions['resolveSecret'];
  private readonly transport: NwcTransport;
  private readonly injectResult: NwcClientOptions['injectResult'];
  private readonly allowSimulatedSuccess: boolean;
  private readonly deploymentEnvironment: string | undefined;

  constructor(options: NwcClientOptions) {
    this.resolveSecret = options.resolveSecret;
    this.transport =
      options.transport ??
      (async () => ({
        success: false,
        errorCode: 'WALLET_OFFLINE',
        errorMessage: 'NWC transport not configured',
      }));
    this.injectResult = options.injectResult;
    this.allowSimulatedSuccess = options.allowSimulatedSuccess === true;
    this.deploymentEnvironment = options.deploymentEnvironment;
  }

  async payInvoiceWithMandate(
    secretRef: string,
    budget: NwcBudgetCheckInput,
    input: NwcPayInvoiceInput,
  ): Promise<NwcPayInvoiceResult> {
    const preflight = checkNwcMandateBudget(budget);
    if (!preflight.allowed) {
      return {
        success: false,
        ...(preflight.errorCode
          ? { errorCode: preflight.errorCode, errorMessage: preflight.errorCode }
          : {}),
      };
    }
    return this.payInvoiceWithSecretRef(secretRef, input);
  }

  async payInvoiceWithSecretRef(
    secretRef: string,
    input: NwcPayInvoiceInput,
  ): Promise<NwcPayInvoiceResult> {
    let uri: string;
    try {
      uri = await this.resolveSecret(secretRef);
    } catch (err) {
      return {
        success: false,
        errorCode: 'WALLET_OFFLINE',
        errorMessage: err instanceof Error ? redactNwcSecrets(err.message) : 'resolve failed',
      };
    }

    let connection: NwcConnectionParams;
    try {
      connection = parseNwcUri(uri);
    } catch (err) {
      return {
        success: false,
        errorCode: 'INVALID_URI',
        errorMessage: err instanceof Error ? redactNwcSecrets(err.message) : 'invalid uri',
      };
    }

    if (this.injectResult) {
      if (!this.allowSimulatedSuccess || isProductionLike(this.deploymentEnvironment)) {
        return {
          success: false,
          errorCode: 'NOT_ALLOWED_IN_PRODUCTION',
          errorMessage: 'NWC simulated success is disabled outside lab/test',
        };
      }
      return typeof this.injectResult === 'function'
        ? this.injectResult(input)
        : this.injectResult;
    }

    try {
      return await this.transport({
        connection,
        invoice: input.invoice,
        ...(input.amountMsat !== undefined ? { amountMsat: input.amountMsat } : {}),
      });
    } catch (err) {
      return {
        success: false,
        errorCode: 'WALLET_OFFLINE',
        errorMessage: err instanceof Error ? redactNwcSecrets(err.message) : 'transport error',
      };
    }
  }

  /** Direct pay — used when caller already resolved URI (tests). Prefer secretRef APIs. */
  async payInvoice(input: NwcPayInvoiceInput): Promise<NwcPayInvoiceResult> {
    if (this.injectResult) {
      if (!this.allowSimulatedSuccess || isProductionLike(this.deploymentEnvironment)) {
        return {
          success: false,
          errorCode: 'NOT_ALLOWED_IN_PRODUCTION',
          errorMessage: 'NWC simulated success is disabled outside lab/test',
        };
      }
      return typeof this.injectResult === 'function'
        ? this.injectResult(input)
        : this.injectResult;
    }
    return {
      success: false,
      errorCode: 'WALLET_OFFLINE',
      errorMessage: 'payInvoice requires payInvoiceWithSecretRef in production paths',
    };
  }
}

/**
 * In-memory vault for lab/tests — maps ref → URI.
 * Production must use KMS/vault; this is never a production secret store.
 */
export class InMemoryNwcSecretVault {
  private readonly secrets = new Map<string, string>();

  put(ref: string, uri: string): void {
    this.secrets.set(ref, uri);
  }

  async get(ref: string): Promise<string> {
    const value = this.secrets.get(ref);
    if (!value) {
      throw new Error(`NWC secret ref not found: ${ref}`);
    }
    return value;
  }

  /** Store URI under a generated ref; returns ref only (safe to persist). */
  store(uri: string, ref?: string): string {
    const id = ref ?? `nwc_vault_${cryptoRandom()}`;
    this.secrets.set(id, uri);
    return id;
  }
}

function cryptoRandom(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
