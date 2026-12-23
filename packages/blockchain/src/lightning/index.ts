export {
  ALLOWED_CLN_METHODS,
  ALLOWED_LND_PERMISSIONS,
  FORBIDDEN_CLN_METHODS,
  FORBIDDEN_LND_PERMISSIONS,
  assertLeastPrivilegeCredentials,
  isForbiddenLightningPermission,
  type CredentialGuardInput,
  type CredentialGuardResult,
} from './credential-guard.js';

export {
  LndClient,
  LndClientError,
  base64ToHex,
  type LndClientConfig,
} from './lnd-client.js';

export {
  ClnClient,
  ClnClientError,
  type ClnClientConfig,
} from './cln-client.js';

export {
  createFeeObligationSettlementInvoice,
  isDualInvoiceMode,
  normalizeLightningFeeMode,
  orchestrateLightningInvoices,
  type CustomerDualInvoiceResult,
  type LightningNodeClient,
  type MerchantPaidPeriodicResult,
  type OrchestrateLightningInput,
  type OrchestrateLightningResult,
} from './orchestrator.js';

export {
  buildLightningSettlementLedgerLines,
  evaluateLightningWatcherState,
  serializeLightningNodeProof,
  verifyLightningSettlement,
  type LightningWatchTarget,
  type LightningWatcherResult,
} from './verifier.js';

export type * from './types.js';
