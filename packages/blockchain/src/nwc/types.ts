export interface NwcConnectionParams {
  /** Wallet pubkey (hex). */
  pubkey: string;
  /** Relay URLs. */
  relays: string[];
  /** Secret key material — never log or return in API responses. */
  secret: string;
  /** Optional lud16 / app metadata from query string. */
  lud16?: string;
  relay?: string;
}

export interface NwcPayInvoiceInput {
  invoice: string;
  amountMsat?: bigint;
  /** Optional correlation for tests / audit (never the secret). */
  correlationId?: string;
}

export interface NwcPayInvoiceResult {
  success: boolean;
  preimage?: string;
  feesPaidMsat?: bigint;
  errorCode?: NwcErrorCode;
  errorMessage?: string;
}

export type NwcErrorCode =
  | 'BUDGET_EXCEEDED'
  | 'MANDATE_REVOKED'
  | 'MANDATE_PAUSED'
  | 'MANDATE_EXPIRED'
  | 'WALLET_OFFLINE'
  | 'PAYMENT_FAILED'
  | 'INVALID_URI'
  | 'NOT_ALLOWED_IN_PRODUCTION'
  | 'INJECTED_FAILURE';

export interface NwcClient {
  payInvoice(input: NwcPayInvoiceInput): Promise<NwcPayInvoiceResult>;
}

export interface NwcBudgetCheckInput {
  status: 'ACTIVE' | 'PAUSED' | 'REVOKED' | 'EXPIRED';
  maxAmountMsat: bigint;
  spentMsatInPeriod: bigint;
  invoiceAmountMsat: bigint;
  expiresAt?: Date | null;
  now?: Date;
}

export interface NwcBudgetCheckResult {
  allowed: boolean;
  errorCode?: NwcErrorCode;
  remainingMsat?: bigint;
}
