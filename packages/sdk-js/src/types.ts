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
  merchant_payment_status?: string;
  fee_payment_status?: string;
  settlement_status?: PaymentStatus;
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
  fee_mode: FeeMode;
  lightning_fee_strategy: LightningFeeStrategy;
  plan_kind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
  fee_bps: number;
  settlement_status: PaymentStatus;
  expires_at: string | null;
  return_url: string | null;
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
  bitcoin: {
    status: string | null;
    merchant_address: string | null;
    fee_address: string | null;
    uri: string | null;
    uses_multi_output: boolean;
    expected_merchant_sats: string | null;
    expected_fee_sats: string | null;
    pay_to_many: Record<string, unknown> | null;
    confirmations: number;
    required_confirmations: number;
    rbf: boolean;
    txid: string | null;
    merchant_vout: number | null;
    fee_vout: number | null;
    fee_below_dust: boolean;
    dust_threshold_sats: string | null;
    plan_kind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
    superseded: boolean;
  } | null;
  lightning: {
    status: string | null;
    mode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE' | null;
    merchant_invoice: string | null;
    fee_invoice: string | null;
    merchant_payment_hash: string | null;
    fee_payment_hash: string | null;
    merchant_amount_sats: string | null;
    fee_amount_sats: string | null;
    merchant_node_pubkey: string | null;
    fee_node_pubkey: string | null;
    independent_invoices: 1 | 2;
    fake_single_payment_split: false;
    superseded: boolean;
  } | null;
  fee_obligation_id: string | null;
  proofs: {
    bitcoin_txid: string | null;
    bitcoin_merchant_outpoint: string | null;
    bitcoin_fee_outpoint: string | null;
    lightning_merchant_r_hash: string | null;
    lightning_fee_r_hash: string | null;
  };
}

export interface FeeObligation {
  id: string;
  payment_intent_id: string | null;
  amount_sats: string;
  status: 'OPEN' | 'INVOICED' | 'PAID' | 'CANCELLED' | 'WRITTEN_OFF';
  reason: string;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface WebhookDelivery {
  id: string;
  webhook_endpoint_id: string;
  event_type: WebhookEventType;
  event_id: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'DEAD_LETTER';
  status_code: number | null;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  created_at: string;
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

export interface CreateMicroCreditAccountInput {
  customerRef: string;
}

export interface CreateMicroCreditTopupInput {
  amountSats: string;
  memo?: string;
  idempotencyKey?: string;
}

export interface DebitMicroCreditInput {
  amountMsats: string;
  memo?: string;
  paymentIntentId?: string;
  idempotencyKey?: string;
}

export interface MicroCreditLedgerEntry {
  id: string;
  direction: 'CREDIT' | 'DEBIT';
  amount_msats: string;
  idempotency_key: string;
  payment_intent_id: string | null;
  memo: string | null;
  created_at: string;
}

export interface MicroCreditAccount {
  id: string;
  customer_ref: string;
  balance_msats: string;
  balance_sats: string;
  remainder_msats: string;
  total_credited_msats: string;
  total_debited_msats: string;
  created_at: string;
  updated_at: string;
  recent_entries?: MicroCreditLedgerEntry[];
}

export interface MicroCreditTopupResult {
  account_id: string;
  payment: PaymentResponse;
  amount_sats: string;
  amount_msats: string;
  credited: false;
  message: string;
}

export interface MicroCreditDebitResult {
  account: MicroCreditAccount;
  entry: MicroCreditLedgerEntry;
  replay: boolean;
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
