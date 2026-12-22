import type {
  FeeMode,
  LightningFeeStrategy,
  PaymentRail,
  PaymentStatus,
  WebhookEventType,
} from '@satoshiflow/contracts';

export type { FeeMode, LightningFeeStrategy, PaymentRail, PaymentStatus, WebhookEventType };

export type SatoshiFlowEnvironment = 'sandbox' | 'live' | 'custom';

export const SANDBOX_BASE_URL = 'https://sandbox.api.satoshiflow.dev';
export const LIVE_BASE_URL = 'https://api.satoshiflow.dev';

export interface CreatePaymentInput {
  amount?: string;
  amountSats?: string;
  currency?: string;
  storeId?: string;
  railPreference?: PaymentRail;
  feeMode?: FeeMode;
  lightningFeeStrategy?: LightningFeeStrategy;
  externalOrderId?: string;
  metadata?: Record<string, unknown>;
  walletSupportsMultiOutput?: boolean;
  /** When omitted, the SDK generates a UUID Idempotency-Key. */
  idempotencyKey?: string;
}

export interface FeeDetails {
  fee_sats: string;
  merchant_sats: string;
  total_sats: string;
  fee_bps: number;
  fee_mode: FeeMode;
  quote_id: string | null;
  quote_expires_at: string | null;
  plan_kind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
  fee_below_dust: boolean;
  dust_threshold_sats: string | null;
}

export interface PaymentResponse {
  id: string;
  status: PaymentStatus;
  rail: PaymentRail;
  fee_mode: FeeMode;
  lightning_fee_strategy: LightningFeeStrategy;
  fee_details: FeeDetails;
  payment_methods: {
    onchain: Record<string, unknown> | null;
    lightning: Record<string, unknown> | null;
  };
  checkout_url: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListPaymentsResult {
  data: PaymentResponse[];
  next_cursor: string | null;
}

export interface CancelPaymentResult {
  id: string;
  status: PaymentStatus;
  previous_status: PaymentStatus;
}

export interface BitcoinPayToManyResponse {
  payment_id: string;
  plan_kind: string;
  merchant_address: string | null;
  merchant_sats: string;
  fee_address: string | null;
  fee_sats: string;
  bip21_splits_outputs: false;
  uses_bip70: false;
  electrum_pay_to_many: Record<string, unknown>;
  sparrow_csv: string;
  bitcoin_core_outputs: Record<string, unknown>;
  instructions: string[];
  [key: string]: unknown;
}

export interface VerifyPsbtInput {
  psbt: string;
  rawTxHex?: string;
}

export interface VerifyPsbtResponse {
  payment_id: string;
  ok: boolean;
  status: string;
  message: string;
  txid: string | null;
  merchant_vout: number | null;
  fee_vout: number | null;
  merchant_sats: string;
  fee_sats: string;
}

export interface LightningPaymentDetails {
  payment_id: string;
  status: PaymentStatus;
  mode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  checkout_url: string | null;
  independent_invoices: 1 | 2;
  customer_wallet_payments: 1 | 2;
  fake_single_payment_split: false;
  merchant: {
    payment_request: string | null;
    payment_hash: string | null;
    node_pubkey: string | null;
    amount_sats: string;
    status: string;
  };
  fee: {
    payment_request: string | null;
    payment_hash: string | null;
    node_pubkey: string | null;
    amount_sats: string;
    status: string;
    obligation_id: string | null;
  };
}

export interface PublicCheckoutView {
  id: string;
  status: PaymentStatus;
  rail: PaymentRail;
  orchestration: 'ONCHAIN' | 'LIGHTNING' | 'BOTH';
  expires_at: string | null;
  amounts: {
    merchant_sats: string;
    fee_sats: string;
    total_sats: string;
    fiat_amount_minor: string | null;
    fiat_currency: string | null;
    exchange_rate_minor_per_btc: string | null;
  };
  merchant_payment_status: string;
  fee_payment_status: string;
  selected_rail: string | null;
  bitcoin: Record<string, unknown> | null;
  lightning: Record<string, unknown> | null;
  fee_obligation_id: string | null;
}

export interface CheckoutStreamEvent {
  event: string;
  paymentId: string;
  status: string;
  at: string;
  [key: string]: unknown;
}

export interface CreateWebhookEndpointInput {
  url: string;
  eventTypes: WebhookEventType[];
  isActive?: boolean;
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  eventTypes: WebhookEventType[];
  isActive: boolean;
  secret?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEnvelope {
  id: string;
  type: WebhookEventType;
  created_at: string;
  data: Record<string, unknown>;
}

export interface WebhookDeliveryReplayResult {
  id: string;
  status: string;
  event_type: WebhookEventType;
  attempts: number;
  next_attempt_at: string | null;
}

export interface SettleFeeObligationInput {
  memo?: string;
  expirySeconds?: number;
}

export interface SettleFeeObligationResult {
  fee_obligation_id: string;
  amount_sats: string;
  payment_request: string;
  payment_hash: string;
  fee_node_pubkey: string;
  status: 'OPEN' | 'INVOICED' | 'PAID' | 'CANCELLED' | 'WRITTEN_OFF';
}

export interface LedgerEntry {
  id: string;
  journal_code: string;
  payment_intent_id: string | null;
  description: string | null;
  created_at: string;
  lines: Array<{
    account_code: string;
    direction: 'DEBIT' | 'CREDIT';
    amount_sats: string;
    memo: string | null;
  }>;
}

export interface ListLedgerEntriesResult {
  data: LedgerEntry[];
  next_cursor: string | null;
}

export interface CreateReconciliationRunInput {
  merchantId?: string;
  paymentIds?: string[];
}

export interface ReconciliationRun {
  id: string;
  merchant_id: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  summary: Record<string, unknown>;
  discrepancies: Array<{
    id: string;
    payment_intent_id: string | null;
    kind: string;
    expected: Record<string, unknown>;
    observed: Record<string, unknown>;
    status: string;
    notes: string | null;
    created_at: string;
    [key: string]: unknown;
  }>;
}
