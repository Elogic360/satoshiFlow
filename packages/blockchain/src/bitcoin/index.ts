export {
  BitcoinRpcClient,
  BitcoinRpcError,
} from './rpc-client.js';

export {
  computeDescriptorChecksum,
  containsPrivateKeyMaterial,
  descriptorAtIndex,
  deriveWatchOnlyAddress,
  DescriptorValidationError,
  detectNetworkFromKey,
  inferScriptTypeFromDescriptor,
  normalizeExtendedPublicKey,
  normalizeWatchOnlyDescriptor,
  stripDescriptorChecksum,
  withDescriptorChecksum,
  type AllocateDerivationIndex,
  type DeriveAddressResult,
  type NormalizedWatchOnlyDescriptor,
} from './descriptor.js';

export {
  buildBip21Uri,
  buildMultiOutputPlan,
  exportPayToMany,
  findOutputByAddress,
  matchMultiOutputPlan,
  satsToBtcString,
  verifyAndBroadcastCustomerPsbt,
  verifyCustomerPsbt,
  type BuildBip21UriOptions,
  type MultiOutputPlan,
  type MultiOutputPlanInput,
  type PayToManyExport,
  type PsbtVerifyResult,
  type PsbtVerifyStatus,
} from './multi-output.js';

export {
  buildReversalLedgerLines,
  buildSettlementLedgerLines,
  classifyLegAmount,
  evaluateWatcherState,
  inspectTransactionOutputs,
  verifyOnChainPayment,
  type OnChainLegStatus,
  type WatcherOutcomeKind,
  type WatcherResult,
  type WatchTarget,
} from './verifier.js';

export type * from './types.js';

/** @deprecated — use a real allocateIndex from AppStore / Prisma. */
export function allocateDerivationIndexPlaceholder(): number {
  throw new Error('allocateDerivationIndexPlaceholder must be replaced with atomic store allocation');
}
