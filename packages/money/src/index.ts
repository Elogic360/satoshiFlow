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
