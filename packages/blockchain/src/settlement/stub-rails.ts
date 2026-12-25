import type { SettlementNetwork } from '@satoshiflow/contracts';
import {
  SettlementRailNotActiveError,
  type SettlementRail,
  type SettlementInstruction,
  type SettlementVerificationInput,
  type SettlementVerificationResult,
} from './types.js';

const FUTURE_NETWORKS: readonly SettlementNetwork[] = [
  'USDT_EVM',
  'USDC_EVM',
  'USDT_TRON',
  'USDC_SOLANA',
  'USDT_TAPROOT_ASSETS',
] as const;

/**
 * Registry stub for future opt-in stablecoin / Taproot Assets rails.
 * create/verify throw until a real plugin is registered.
 */
export class StubSettlementRail implements SettlementRail {
  readonly active = false;

  constructor(readonly network: SettlementNetwork) {
    if (!(FUTURE_NETWORKS as readonly string[]).includes(network)) {
      throw new Error(`StubSettlementRail only accepts future networks, got ${network}`);
    }
  }

  async createInstruction(): Promise<SettlementInstruction> {
    throw new SettlementRailNotActiveError(this.network);
  }

  async verifySettlement(
    _input: SettlementVerificationInput,
  ): Promise<SettlementVerificationResult> {
    throw new SettlementRailNotActiveError(this.network);
  }
}

export function createFutureSettlementStubs(): SettlementRail[] {
  return FUTURE_NETWORKS.map((network) => new StubSettlementRail(network));
}
