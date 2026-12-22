/**
 * Shared Lightning types for LND/CLN adapters, dual-invoice orchestration,
 * and independent settlement verification.
 */

export type LightningImplementation = 'LND' | 'CLN';

/**
 * Protocol-valid non-custodial Lightning fee modes.
 * - MERCHANT_PAID_PERIODIC: one BOLT11 on merchant node + FeeObligation
 * - CUSTOMER_DUAL_INVOICE: two independent BOLT11 invoices (merchant + fee nodes)
 * - TWO_STEP_CUSTOMER: frozen-contract alias of CUSTOMER_DUAL_INVOICE
 */
export type LightningFeeMode =
  | 'MERCHANT_PAID_PERIODIC'
  | 'CUSTOMER_DUAL_INVOICE'
  | 'TWO_STEP_CUSTOMER';

export type LightningInvoiceState =
  | 'OPEN'
  | 'SETTLED'
  | 'CANCELED'
  | 'ACCEPTED'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface LightningNodeCredentials {
  implementation: LightningImplementation;
  /** REST / JSON-RPC base URL (https://host:port) */
  endpoint: string;
  /** Hex-encoded macaroon (LND) or rune string (CLN) */
  credential: string;
  /** Optional PEM-encoded TLS CA / server cert for pinning */
  tlsCertPem?: string;
  /**
   * Defaults to true. Lab/regtest may set false for ephemeral self-signed certs
   * when an explicit PEM is not provided.
   */
  rejectUnauthorized?: boolean;
  /** Optional human label used by credential-guard (e.g. filename). */
  credentialLabel?: string;
  /** Declared permission scopes for least-privilege checks. */
  declaredPermissions?: string[];
}

export interface LightningNodeInfo {
  pubkey: string;
  alias: string;
  network: string;
  syncedToChain: boolean;
  blockHeight: number;
  version: string;
}

export interface AddInvoiceInput {
  amountSats: bigint;
  memo: string;
  expirySeconds?: number;
  /** Optional client-supplied label (CLN requires unique labels). */
  label?: string;
}

export interface LightningInvoice {
  paymentRequest: string;
  /** Hex-encoded payment hash (r_hash) */
  paymentHash: string;
  amountSats: bigint;
  memo: string;
  expirySeconds: number;
  state: LightningInvoiceState;
  /** Settled amount when known */
  amountPaidSats: bigint | null;
  settledAt: Date | null;
  /** Destination node pubkey when known from decode */
  destinationPubkey: string | null;
  creationDate: Date | null;
}

export interface DecodePayReqResult {
  paymentHash: string;
  destinationPubkey: string;
  amountSats: bigint;
  description: string;
  expirySeconds: number;
  timestamp: number;
}

/** Explicit UX contract: one checkout URL ≠ one wallet payment when dual-invoice. */
export interface LightningCheckoutPresentation {
  /** Single hosted checkout URL for the payment */
  checkoutUrl: string;
  feeMode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  /** Number of independent BOLT11 invoices the customer must pay */
  independentInvoices: 1 | 2;
  /** Number of independent wallet payments (taps) required from the customer */
  customerWalletPayments: 1 | 2;
  /** True only when a single BOLT11 covers the merchant sale */
  singleCustomerInvoice: boolean;
  /** Explicitly false — BOLT11/MPP cannot split across two unrelated pubkeys */
  fakeSinglePaymentSplit: false;
}

export interface LightningNodeProof {
  rail: 'LIGHTNING';
  merchantPaymentHash: string;
  merchantNodePubkey: string;
  merchantSettledSats: bigint;
  feePaymentHash?: string;
  feeNodePubkey?: string;
  feeSettledSats?: bigint;
  feeObligationId?: string;
}

export type LightningLegStatus =
  | 'PENDING'
  | 'OPEN'
  | 'CONFIRMED'
  | 'UNPAID'
  | 'BILLED_PERIODIC'
  | 'EXPIRED'
  | 'CANCELED'
  | 'FAILED';

export type LightningWatcherOutcomeKind =
  | 'UNCHANGED'
  | 'MERCHANT_SETTLED'
  | 'FEE_SETTLED'
  | 'PAID'
  | 'FEE_PENDING'
  | 'EXPIRED'
  | 'FAILED'
  | 'CANCELED';
