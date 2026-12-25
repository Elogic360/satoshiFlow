import type { SettlementNetwork } from '@satoshiflow/contracts';
import { BitcoinOnchainSettlementRail } from './bitcoin-onchain-rail.js';
import { BitcoinLightningSettlementRail } from './bitcoin-lightning-rail.js';
import { createFutureSettlementStubs } from './stub-rails.js';
import type { SettlementRail } from './types.js';

export class SettlementRailRegistry {
  private readonly rails = new Map<SettlementNetwork, SettlementRail>();

  constructor(rails?: SettlementRail[]) {
    const defaults: SettlementRail[] = [
      new BitcoinOnchainSettlementRail(),
      new BitcoinLightningSettlementRail(),
      ...createFutureSettlementStubs(),
    ];
    for (const rail of rails ?? defaults) {
      this.register(rail);
    }
  }

  register(rail: SettlementRail): void {
    this.rails.set(rail.network, rail);
  }

  get(network: SettlementNetwork): SettlementRail | undefined {
    return this.rails.get(network);
  }

  require(network: SettlementNetwork): SettlementRail {
    const rail = this.rails.get(network);
    if (!rail) {
      throw new Error(`No settlement rail registered for ${network}`);
    }
    return rail;
  }

  listActive(): SettlementRail[] {
    return [...this.rails.values()].filter((r) => r.active);
  }

  listAll(): SettlementRail[] {
    return [...this.rails.values()];
  }
}

let defaultRegistry: SettlementRailRegistry | null = null;

export function getDefaultSettlementRegistry(): SettlementRailRegistry {
  if (!defaultRegistry) {
    defaultRegistry = new SettlementRailRegistry();
  }
  return defaultRegistry;
}
