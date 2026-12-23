export type ReconciliationRunStatus =
  | 'RUNNING'
  | 'CLEAN'
  | 'DISCREPANCIES_FOUND'
  | 'FAILED';

export type ReconciliationDiscrepancyStatus = 'OPEN' | 'RESOLVED' | 'IGNORED';

export interface ReconciliationRunRecord {
  id: string;
  merchantId: string | null;
  status: ReconciliationRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  summary: ReconciliationSummary | null;
}

export interface ReconciliationDiscrepancyRecord {
  id: string;
  runId: string;
  paymentIntentId: string | null;
  kind: string;
  expectedJson: Record<string, unknown> | null;
  observedJson: Record<string, unknown> | null;
  status: ReconciliationDiscrepancyStatus;
  notes: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface ReconciliationSummary {
  paymentsChecked: number;
  bitcoinOutputsChecked: number;
  lightningInvoicesChecked: number;
  feeObligationsChecked: number;
  merchantReceiptSatsLedger: string;
  merchantReceiptSatsNode: string;
  platformFeeSatsLedger: string;
  platformFeeSatsNode: string;
  platformFeeSatsObligationsSettled: string;
  zeroCommingling: boolean;
  discrepancyCount: number;
  proofs: {
    merchantDirectReceiptsMatch: boolean;
    platformFeeRevenueMatches: boolean;
    zeroComminglingOfMerchantProceeds: boolean;
  };
}

export type DiscrepancyKind =
  | 'BITCOIN_OUTPUT_MISMATCH'
  | 'BITCOIN_OUTPUT_MISSING'
  | 'LIGHTNING_INVOICE_MISMATCH'
  | 'LIGHTNING_INVOICE_MISSING'
  | 'FEE_OBLIGATION_MISMATCH'
  | 'LEDGER_NODE_BALANCE_MISMATCH'
  | 'COMMINGLING_DETECTED'
  | 'MERCHANT_RECEIPT_IN_PLATFORM_ACCOUNT';
