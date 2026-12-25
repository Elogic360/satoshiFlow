import type { SettlementNetwork } from '@satoshiflow/contracts';

/**
 * Rail-agnostic settlement adapter (Phase 11 Mode 5).
 * Active implementations: Bitcoin On-Chain + Lightning.
 * Future stablecoin / Taproot Assets plugins register without mutating PaymentRail.
 */
export interface SettlementInstruction {
  network: SettlementNetwork;
  /** Merchant destination (address, invoice, or chain-specific handle). */
  merchantDestination: string;
  /** Optional platform fee destination for atomic fee-split routers. */
  feeDestination?: string | null;
  amountAtomic: bigint;
  feeAtomic: bigint;
  metadata?: Record<string, unknown>;
}

export interface SettlementVerificationInput {
  network: SettlementNetwork;
  merchantDestination: string;
  expectedAmountAtomic: bigint;
  expectedFeeAtomic: bigint;
  evidence: Record<string, unknown>;
}

export interface SettlementVerificationResult {
  verified: boolean;
  merchantReceivedAtomic: bigint;
  feeReceivedAtomic: bigint;
  evidenceId: string;
  details?: Record<string, unknown>;
}

export interface SettlementRail {
  readonly network: SettlementNetwork;
  /** Whether this rail is production-ready (vs stub/registry placeholder). */
  readonly active: boolean;
  createInstruction(input: {
    merchantDestination: string;
    feeDestination?: string | null;
    amountAtomic: bigint;
    feeAtomic: bigint;
    metadata?: Record<string, unknown>;
  }): Promise<SettlementInstruction>;
  verifySettlement(input: SettlementVerificationInput): Promise<SettlementVerificationResult>;
}

export class SettlementRailNotActiveError extends Error {
  constructor(network: SettlementNetwork) {
    super(`Settlement rail ${network} is not active yet (stub only)`);
    this.name = 'SettlementRailNotActiveError';
  }
}
