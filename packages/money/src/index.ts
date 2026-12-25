export {
  DEFAULT_DUST_RELAY_FEE_SAT_PER_VB,
  DUST_THRESHOLDS_SATS,
  dustThresholdSats,
  isAboveDust,
  isFeeOutputAllowed,
  OUTPUT_SCRIPT_TYPES,
  type OutputScriptType,
} from './dust.js';

export {
  DEFAULT_FEE_BPS,
  calculateCustomerPaysFee,
  calculateFee,
  calculateMerchantPaysFee,
  planOnChainFeeSplit,
  type FeeCalculation,
  type FeeSplitMode,
  type OnChainFeePlan,
  type OnChainFeePlanKind,
  type PlanOnChainFeeOptions,
} from './fees.js';

export {
  CONFIRMATION_TIER_0_1_BTC_SATS,
  CONFIRMATION_TIER_1_BTC_SATS,
  MICRO_LIGHTNING_PREF_SATS,
  MSATS_PER_BTC,
  MSATS_PER_SAT,
  STANDARD_LIGHTNING_MAX_HTLC_SATS,
  assertNonNegativeMsats,
  assertPositiveMsats,
  calculateFeeMsats,
  convertFiatToMsats,
  msatsToSatsFloor,
  recommendRailForAmount,
  recommendedConfirmationsForSats,
  resolveRequiredConfirmations,
  satsToMsats,
  type RecommendedRail,
} from './msats.js';
