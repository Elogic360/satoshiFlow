import type { SettlementRail, SettlementInstruction, SettlementVerificationInput, SettlementVerificationResult } from './types.js';

/**
 * Active Bitcoin Lightning settlement adapter.
 * Merchant invoice settles on merchant node; fee is independent.
 */
export class BitcoinLightningSettlementRail implements SettlementRail {
  readonly network = 'BITCOIN_LIGHTNING' as const;
  readonly active = true;

  async createInstruction(input: {
    merchantDestination: string;
    feeDestination?: string | null;
    amountAtomic: bigint;
    feeAtomic: bigint;
    metadata?: Record<string, unknown>;
  }): Promise<SettlementInstruction> {
    if (!input.merchantDestination) {
      throw new Error('merchantDestination (BOLT11) is required for BITCOIN_LIGHTNING');
    }
    if (input.amountAtomic < 0n || input.feeAtomic < 0n) {
      throw new Error('amounts must be non-negative sats/msats as documented in metadata');
    }
    return {
      network: this.network,
      merchantDestination: input.merchantDestination,
      feeDestination: input.feeDestination ?? null,
      amountAtomic: input.amountAtomic,
      feeAtomic: input.feeAtomic,
      metadata: {
        unit: (input.metadata?.['unit'] as string | undefined) ?? 'sats',
        ...input.metadata,
      },
    };
  }

  async verifySettlement(
    input: SettlementVerificationInput,
  ): Promise<SettlementVerificationResult> {
    const paymentHash = String(
      input.evidence['paymentHash'] ?? input.evidence['payment_hash'] ?? '',
    );
    const settled = Boolean(
      input.evidence['settled'] ?? input.evidence['merchantSettled'] ?? false,
    );
    const merchantReceived = BigInt(
      String(
        input.evidence['merchantReceivedSats'] ??
          input.evidence['merchant_received_sats'] ??
          (settled ? input.expectedAmountAtomic : 0n),
      ),
    );
    const feeReceived = BigInt(
      String(input.evidence['feeReceivedSats'] ?? input.evidence['fee_received_sats'] ?? 0),
    );
    const verified =
      Boolean(paymentHash) &&
      settled &&
      merchantReceived >= input.expectedAmountAtomic;

    return {
      verified,
      merchantReceivedAtomic: merchantReceived,
      feeReceivedAtomic: feeReceived,
      evidenceId: paymentHash ? `ln:${paymentHash}` : `ln:unverified:${Date.now()}`,
      details: { settled },
    };
  }
}
