import type { LightningFeeStrategy } from '@satoshiflow/contracts';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { LndClient } from './lnd-client.js';
import type {
  LightningCheckoutPresentation,
  LightningFeeMode,
  LightningInvoice,
} from './types.js';

export type LightningNodeClient = Pick<
  LndClient,
  'getInfo' | 'addInvoice' | 'lookupInvoice' | 'decodePayReq'
>;

export function normalizeLightningFeeMode(
  strategy: LightningFeeStrategy | LightningFeeMode,
): 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE' {
  if (strategy === 'MERCHANT_PAID_PERIODIC') {
    return 'MERCHANT_PAID_PERIODIC';
  }
  // TWO_STEP_CUSTOMER is the frozen-contract alias of CUSTOMER_DUAL_INVOICE
  return 'CUSTOMER_DUAL_INVOICE';
}

export function isDualInvoiceMode(
  strategy: LightningFeeStrategy | LightningFeeMode,
): boolean {
  return normalizeLightningFeeMode(strategy) === 'CUSTOMER_DUAL_INVOICE';
}

export interface OrchestrateLightningInput {
  paymentId: string;
  checkoutUrl: string;
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  feeMode: LightningFeeStrategy | LightningFeeMode;
  memo?: string;
  expirySeconds?: number;
  /** Merchant's own Lightning node (sale invoice destination). */
  merchantNode: LightningNodeClient;
  /**
   * SatoshiFlow fee node — required for CUSTOMER_DUAL_INVOICE.
   * Unused for MERCHANT_PAID_PERIODIC (fee billed via FeeObligation).
   */
  feeNode?: LightningNodeClient | null;
  /** Pre-created FeeObligation id when using MERCHANT_PAID_PERIODIC. */
  feeObligationId?: string | null;
}

export interface MerchantPaidPeriodicResult {
  feeMode: 'MERCHANT_PAID_PERIODIC';
  presentation: LightningCheckoutPresentation;
  merchantInvoice: LightningInvoice;
  merchantNodePubkey: string;
  feeInvoice: null;
  feeNodePubkey: null;
  feeObligationId: string;
  /** Explicit: customer pays exactly one BOLT11. */
  customerWalletPayments: 1;
  independentInvoices: 1;
}

export interface CustomerDualInvoiceResult {
  feeMode: 'CUSTOMER_DUAL_INVOICE';
  presentation: LightningCheckoutPresentation;
  merchantInvoice: LightningInvoice;
  merchantNodePubkey: string;
  feeInvoice: LightningInvoice;
  feeNodePubkey: string;
  feeObligationId: null;
  /** Explicit: customer pays two independent BOLT11 invoices. */
  customerWalletPayments: 2;
  independentInvoices: 2;
}

export type OrchestrateLightningResult =
  | MerchantPaidPeriodicResult
  | CustomerDualInvoiceResult;

/**
 * Non-custodial dual-node invoice orchestrator.
 *
 * NEVER creates a fake single-payment split across two unrelated Lightning nodes.
 * BOLT 11 / MPP pays one destination pubkey only.
 */
export async function orchestrateLightningInvoices(
  input: OrchestrateLightningInput,
): Promise<OrchestrateLightningResult> {
  if (input.merchantAmountSats <= 0n) {
    throw new SatoshiFlowError({
      code: 'INVALID_ARGUMENT',
      message: 'merchantAmountSats must be positive',
    });
  }

  const feeMode = normalizeLightningFeeMode(input.feeMode);
  const merchantInfo = await input.merchantNode.getInfo();
  const memoBase = input.memo ?? `SatoshiFlow ${input.paymentId}`;
  const expiry = input.expirySeconds ?? 3600;

  const merchantInvoice = await input.merchantNode.addInvoice({
    amountSats: input.merchantAmountSats,
    memo: `${memoBase} · merchant`,
    expirySeconds: expiry,
    label: `sf_merch_${input.paymentId}`,
  });

  // Verify destination when decode is available
  try {
    const decoded = await input.merchantNode.decodePayReq(merchantInvoice.paymentRequest);
    if (decoded.destinationPubkey && decoded.destinationPubkey !== merchantInfo.pubkey) {
      throw new SatoshiFlowError({
        code: 'INTERNAL',
        message: 'Merchant invoice destination pubkey does not match merchant node',
        details: {
          expected: merchantInfo.pubkey,
          actual: decoded.destinationPubkey,
        },
      });
    }
    merchantInvoice.destinationPubkey = decoded.destinationPubkey || merchantInfo.pubkey;
  } catch (error) {
    if (error instanceof SatoshiFlowError) throw error;
    merchantInvoice.destinationPubkey = merchantInfo.pubkey;
  }

  if (feeMode === 'MERCHANT_PAID_PERIODIC') {
    if (!input.feeObligationId) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: 'MERCHANT_PAID_PERIODIC requires a FeeObligation id',
      });
    }

    const presentation: LightningCheckoutPresentation = {
      checkoutUrl: input.checkoutUrl,
      feeMode: 'MERCHANT_PAID_PERIODIC',
      independentInvoices: 1,
      customerWalletPayments: 1,
      singleCustomerInvoice: true,
      fakeSinglePaymentSplit: false,
    };

    return {
      feeMode: 'MERCHANT_PAID_PERIODIC',
      presentation,
      merchantInvoice,
      merchantNodePubkey: merchantInfo.pubkey,
      feeInvoice: null,
      feeNodePubkey: null,
      feeObligationId: input.feeObligationId,
      customerWalletPayments: 1,
      independentInvoices: 1,
    };
  }

  // CUSTOMER_DUAL_INVOICE — two independent BOLT11 invoices, never one fake split.
  if (!input.feeNode) {
    throw new SatoshiFlowError({
      code: 'CONFIG_ERROR',
      message: 'CUSTOMER_DUAL_INVOICE requires SatoshiFlow fee Lightning node',
    });
  }
  if (input.feeAmountSats <= 0n) {
    throw new SatoshiFlowError({
      code: 'INVALID_ARGUMENT',
      message: 'CUSTOMER_DUAL_INVOICE requires positive feeAmountSats',
    });
  }

  const feeInfo = await input.feeNode.getInfo();
  if (feeInfo.pubkey === merchantInfo.pubkey) {
    throw new SatoshiFlowError({
      code: 'CONFIG_ERROR',
      message:
        'Merchant node and SatoshiFlow fee node must be distinct pubkeys (non-custodial dual-invoice)',
    });
  }

  const feeInvoice = await input.feeNode.addInvoice({
    amountSats: input.feeAmountSats,
    memo: `${memoBase} · satoshiflow fee`,
    expirySeconds: expiry,
    label: `sf_fee_${input.paymentId}`,
  });

  try {
    const decodedFee = await input.feeNode.decodePayReq(feeInvoice.paymentRequest);
    if (decodedFee.destinationPubkey && decodedFee.destinationPubkey !== feeInfo.pubkey) {
      throw new SatoshiFlowError({
        code: 'INTERNAL',
        message: 'Fee invoice destination pubkey does not match SatoshiFlow fee node',
      });
    }
    feeInvoice.destinationPubkey = decodedFee.destinationPubkey || feeInfo.pubkey;
  } catch (error) {
    if (error instanceof SatoshiFlowError) throw error;
    feeInvoice.destinationPubkey = feeInfo.pubkey;
  }

  // Hard invariant: two different payment hashes (independent preimages)
  if (feeInvoice.paymentHash === merchantInvoice.paymentHash) {
    throw new SatoshiFlowError({
      code: 'INTERNAL',
      message: 'Merchant and fee invoices must have independent payment hashes',
    });
  }

  const presentation: LightningCheckoutPresentation = {
    checkoutUrl: input.checkoutUrl,
    feeMode: 'CUSTOMER_DUAL_INVOICE',
    independentInvoices: 2,
    customerWalletPayments: 2,
    singleCustomerInvoice: false,
    fakeSinglePaymentSplit: false,
  };

  return {
    feeMode: 'CUSTOMER_DUAL_INVOICE',
    presentation,
    merchantInvoice,
    merchantNodePubkey: merchantInfo.pubkey,
    feeInvoice,
    feeNodePubkey: feeInfo.pubkey,
    feeObligationId: null,
    customerWalletPayments: 2,
    independentInvoices: 2,
  };
}

/**
 * Create a BOLT11 settlement invoice on SatoshiFlow's fee node for a FeeObligation.
 */
export async function createFeeObligationSettlementInvoice(input: {
  feeNode: LightningNodeClient;
  feeObligationId: string;
  amountSats: bigint;
  memo?: string;
  expirySeconds?: number;
}): Promise<{ invoice: LightningInvoice; feeNodePubkey: string }> {
  if (input.amountSats <= 0n) {
    throw new SatoshiFlowError({
      code: 'INVALID_ARGUMENT',
      message: 'Fee obligation settlement amount must be positive',
    });
  }
  const info = await input.feeNode.getInfo();
  const invoice = await input.feeNode.addInvoice({
    amountSats: input.amountSats,
    memo: input.memo ?? `SatoshiFlow fee obligation ${input.feeObligationId}`,
    expirySeconds: input.expirySeconds ?? 86_400,
    label: `sf_fob_${input.feeObligationId}`,
  });
  invoice.destinationPubkey = info.pubkey;
  return { invoice, feeNodePubkey: info.pubkey };
}
