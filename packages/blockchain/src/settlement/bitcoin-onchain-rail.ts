import type { SettlementRail, SettlementInstruction, SettlementVerificationInput, SettlementVerificationResult } from './types.js';

/**
 * Active Bitcoin on-chain settlement adapter.
 * Wraps watch-only dual-output semantics without custody.
 */
export class BitcoinOnchainSettlementRail implements SettlementRail {
  readonly network = 'BITCOIN_ONCHAIN' as const;
  readonly active = true;

  async createInstruction(input: {
    merchantDestination: string;
    feeDestination?: string | null;
    amountAtomic: bigint;
    feeAtomic: bigint;
    metadata?: Record<string, unknown>;
  }): Promise<SettlementInstruction> {
    if (!input.merchantDestination) {
      throw new Error('merchantDestination is required for BITCOIN_ONCHAIN');
    }
    if (input.amountAtomic < 0n || input.feeAtomic < 0n) {
      throw new Error('amounts must be non-negative satoshis');
    }
    return {
      network: this.network,
      merchantDestination: input.merchantDestination,
      feeDestination: input.feeDestination ?? null,
      amountAtomic: input.amountAtomic,
      feeAtomic: input.feeAtomic,
      metadata: {
        unit: 'sats',
        dualOutput: Boolean(input.feeDestination && input.feeAtomic > 0n),
        ...input.metadata,
      },
    };
  }

  async verifySettlement(
    input: SettlementVerificationInput,
  ): Promise<SettlementVerificationResult> {
    const merchantReceived = BigInt(
      String(input.evidence['merchantReceivedSats'] ?? input.evidence['merchant_received_sats'] ?? 0),
    );
    const feeReceived = BigInt(
      String(input.evidence['feeReceivedSats'] ?? input.evidence['fee_received_sats'] ?? 0),
    );
    const txid = String(input.evidence['txid'] ?? '');
    const confirmations = Number(input.evidence['confirmations'] ?? 0);
    const required = Number(input.evidence['requiredConfirmations'] ?? 1);
    const verified =
      Boolean(txid) &&
      merchantReceived >= input.expectedAmountAtomic &&
      feeReceived >= input.expectedFeeAtomic &&
      confirmations >= required;

    return {
      verified,
      merchantReceivedAtomic: merchantReceived,
      feeReceivedAtomic: feeReceived,
      evidenceId: txid ? `btc:${txid}` : `btc:unverified:${Date.now()}`,
      details: { confirmations, required },
    };
  }
}
