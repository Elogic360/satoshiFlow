import type {
  BillingInterval,
  BillingPlan,
  BillingPlanKind,
  CancelPaymentResult,
  CreateBillingPlanInput,
  CreateInstallmentPartialPaymentResult,
  CreateInstallmentPaymentInput,
  CreateInstallmentPlanInput,
  CreateMandateInput,
  CreateMicroCreditAccountInput,
  CreateMicroCreditTopupInput,
  CreateReconciliationRunInput,
  CreateSubscriptionInput,
  CreateWebhookEndpointInput,
  DebitMicroCreditInput,
  FeeObligation,
  FxPolicy,
  InstallmentPayment,
  InstallmentPlan,
  InstallmentPlanStatus,
  LedgerEntry,
  LightningPaymentDetails,
  ListBillingPlansResult,
  ListInstallmentPlansResult,
  ListLedgerEntriesResult,
  ListPaymentsResult,
  ListSubscriptionsResult,
  Mandate,
  MandatePeriod,
  MandateStatus,
  MicroCreditAccount,
  MicroCreditDebitResult,
  MicroCreditLedgerEntry,
  MicroCreditTopupResult,
  PaymentResponse,
  PaymentStatus,
  ReconciliationRun,
  RenewSubscriptionInput,
  RenewSubscriptionResult,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
  Subscription,
  SubscriptionStatus,
  UpdateBillingPlanInput,
  WebhookDelivery,
  WebhookDeliveryReplayResult,
  WebhookEndpoint,
  WebhookEventType,
} from '@satoshiflow/sdk-js';

export type {
  BillingInterval,
  BillingPlan,
  BillingPlanKind,
  CancelPaymentResult,
  CreateBillingPlanInput,
  CreateInstallmentPartialPaymentResult,
  CreateInstallmentPaymentInput,
  CreateInstallmentPlanInput,
  CreateMandateInput,
  CreateMicroCreditAccountInput,
  CreateMicroCreditTopupInput,
  CreateReconciliationRunInput,
  CreateSubscriptionInput,
  CreateWebhookEndpointInput,
  DebitMicroCreditInput,
  FeeObligation,
  FxPolicy,
  InstallmentPayment,
  InstallmentPlan,
  InstallmentPlanStatus,
  LedgerEntry,
  LightningPaymentDetails,
  ListBillingPlansResult,
  ListInstallmentPlansResult,
  ListLedgerEntriesResult,
  ListPaymentsResult,
  ListSubscriptionsResult,
  Mandate,
  MandatePeriod,
  MandateStatus,
  MicroCreditAccount,
  MicroCreditDebitResult,
  MicroCreditLedgerEntry,
  MicroCreditTopupResult,
  PaymentResponse,
  PaymentStatus,
  ReconciliationRun,
  RenewSubscriptionInput,
  RenewSubscriptionResult,
  SettleFeeObligationInput,
  SettleFeeObligationResult,
  Subscription,
  SubscriptionStatus,
  UpdateBillingPlanInput,
  WebhookDelivery,
  WebhookDeliveryReplayResult,
  WebhookEndpoint,
  WebhookEventType,
};

export interface MerchantPublic {
  id: string;
  name: string;
  slug: string;
}

export interface UserPublic {
  id: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'FINANCE' | 'DEVELOPER' | 'VIEWER';
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType?: string;
  expiresIn?: number;
}

export interface AuthSessionResponse {
  merchant: MerchantPublic;
  user: UserPublic;
  tokens: TokenPair;
}

export interface RegisterMerchantRequest {
  merchantName: string;
  merchantSlug: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface ApiKeyScope {
  readonly scope:
    | 'payments:read'
    | 'payments:write'
    | 'webhooks:manage'
    | 'wallets:manage'
    | 'ledger:read';
}

export interface ApiKeyPublic {
  id: string;
  prefix: string;
  scopes: Array<ApiKeyScope['scope']>;
  isLive: boolean;
  revokedAt: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  name?: string | null;
  label?: string | null;
  businessName?: string | null;
}

export interface ApiKeyCreated extends ApiKeyPublic {
  secret: string;
}

export interface CreateApiKeyRequest {
  name?: string;
  label?: string;
  businessName?: string;
  scopes: Array<ApiKeyScope['scope']>;
  isLive?: boolean;
  expiresAt?: string;
}

export interface OnchainWalletConfigRequest {
  descriptor: string;
  network?: 'regtest' | 'testnet' | 'signet' | 'mainnet';
  preferredScriptType?: 'P2PKH' | 'P2WPKH' | 'P2WSH' | 'P2TR';
}

export interface LightningWalletConfigRequest {
  nodePubkey: string;
  endpoint: string;
  credentialHex: string;
  tlsCertFingerprint?: string;
  credentialLabel?: string;
  implementation?: 'LND' | 'CLN';
  allowedScopes?: string[];
}

export interface MerchantWalletConfig {
  id?: string;
  merchantId?: string;
  onchainDescriptor: string | null;
  onchainNetwork: string | null;
  onchainPreferredScriptType?: string | null;
  lightningNodePubkey: string | null;
  lightningEndpoint: string | null;
  lightningTlsCertFingerprint?: string | null;
  lightningImplementation?: string | null;
  lightningCredentialLabel?: string | null;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    request_id?: string;
  };
}

export interface OpenApiDocument {
  openapi?: string;
  info?: {
    title?: string;
    version?: string;
    description?: string;
  };
}

export interface ListPaymentsQuery {
  cursor?: string;
  limit?: number;
  status?: PaymentStatus;
  apiKeyId?: string;
}

export interface ListLedgerQuery {
  cursor?: string;
  limit?: number;
  apiKeyId?: string;
}

export interface ListFeeObligationsQuery {
  apiKeyId?: string;
}

export interface ListSubscriptionsQuery {
  status?: SubscriptionStatus;
  apiKeyId?: string;
}

export interface ListInstallmentPlansQuery {
  status?: InstallmentPlanStatus;
  apiKeyId?: string;
}

export interface ListMandatesResult {
  data: Mandate[];
}

export interface ListMicroCreditAccountsResult {
  data: MicroCreditAccount[];
}

export interface ReconciliationByApiKeyRow {
  api_key_id: string | null;
  business_name: string | null;
  label: string | null;
  prefix: string | null;
  payment_count: number;
  settled_merchant_msat: string;
  fee_obligation_msat: string;
  settled_fee_msat: string;
  discrepancy_msat: string;
  status: string;
}

export interface ReconciliationByApiKeyResult {
  data: ReconciliationByApiKeyRow[];
}

export interface UpdateWebhookEndpointRequest {
  url?: string;
  eventTypes?: WebhookEventType[];
  isActive?: boolean;
}