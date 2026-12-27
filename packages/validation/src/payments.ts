import { FEE_MODES, LIGHTNING_FEE_STRATEGIES, PAYMENT_RAILS, PAYMENT_STATUSES } from '@satoshiflow/contracts';
import { z } from 'zod';
import { paginationQuerySchema } from './common.js';

export const createPaymentRequestSchema = z
  .object({
    amount: z
      .string()
      .regex(/^\d+(\.\d{1,8})?$/, 'amount must be a decimal string')
      .optional(),
    currency: z.string().min(3).max(8).default('USD'),
    /** Optional commerce store reference (opaque until Store module lands). */
    storeId: z.string().uuid().optional(),
    /** Prefer exact satoshi amount when known — skips FX conversion. */
    amountSats: z
      .string()
      .regex(/^\d+$/, 'amountSats must be an integer string')
      .optional(),
    railPreference: z.enum(PAYMENT_RAILS).default('AUTO'),
    feeMode: z.enum(FEE_MODES).default('CUSTOMER_PAYS'),
    lightningFeeStrategy: z.enum(LIGHTNING_FEE_STRATEGIES).default('MERCHANT_PAID_PERIODIC'),
    externalOrderId: z.string().min(1).max(200).optional(),
    metadata: z.record(z.unknown()).optional(),
    walletSupportsMultiOutput: z.boolean().default(true),
    /** Dashboard JWT may attribute a payment to an owned API key. Ignored for API-key auth. */
    apiKeyId: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.amount && !value.amountSats) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount'],
        message: 'Either amount or amountSats is required',
      });
    }
  });

export type CreatePaymentRequest = z.infer<typeof createPaymentRequestSchema>;

export const feeDetailsSchema = z.object({
  fee_sats: z.string(),
  merchant_sats: z.string(),
  total_sats: z.string(),
  fee_bps: z.number().int(),
  fee_mode: z.enum(FEE_MODES),
  quote_id: z.string().nullable(),
  quote_expires_at: z.string().datetime().nullable(),
  plan_kind: z.enum(['DUAL_OUTPUT', 'MERCHANT_PAID_PERIODIC']),
  fee_below_dust: z.boolean(),
  dust_threshold_sats: z.string().nullable(),
});

export const paymentResponseSchema = z.object({
  id: z.string(),
  status: z.enum(PAYMENT_STATUSES),
  rail: z.enum(PAYMENT_RAILS),
  fee_mode: z.enum(FEE_MODES),
  lightning_fee_strategy: z.enum(LIGHTNING_FEE_STRATEGIES),
  merchant_payment_status: z.string().optional(),
  fee_payment_status: z.string().optional(),
  settlement_status: z.enum(PAYMENT_STATUSES).optional(),
  fee_details: feeDetailsSchema,
  payment_methods: z.object({
    onchain: z
      .object({
        mode: z.enum(['DUAL_OUTPUT', 'SINGLE_MERCHANT_URI']),
        merchant_address: z.string().nullable(),
        fee_address: z.string().nullable(),
        merchant_sats: z.string(),
        fee_sats: z.string(),
        uri: z.string().nullable(),
        fee_obligation_id: z.string().nullable(),
        txid: z.string().nullable().optional(),
        merchant_vout: z.number().int().nullable().optional(),
        fee_vout: z.number().int().nullable().optional(),
        confirmations: z.number().int().nonnegative().optional(),
        required_confirmations: z.number().int().nonnegative().optional(),
      })
      .nullable(),
    lightning: z
      .object({
        mode: z.enum(['MERCHANT_PAID_PERIODIC', 'CUSTOMER_DUAL_INVOICE']),
        /** Number of independent BOLT11 invoices the customer must pay (1 or 2). */
        independent_invoices: z.union([z.literal(1), z.literal(2)]),
        /** Number of independent wallet payments/taps required from the customer. */
        customer_wallet_payments: z.union([z.literal(1), z.literal(2)]),
        /** Always false — BOLT11/MPP cannot split across two unrelated pubkeys. */
        fake_single_payment_split: z.literal(false),
        merchant_invoice: z.string().nullable(),
        merchant_payment_hash: z.string().nullable(),
        merchant_node_pubkey: z.string().nullable(),
        fee_invoice: z.string().nullable(),
        fee_payment_hash: z.string().nullable(),
        fee_node_pubkey: z.string().nullable(),
        fee_obligation_id: z.string().nullable(),
      })
      .nullable(),
  }),
  checkout_url: z.string().url().nullable(),
  expires_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export const lightningPaymentDetailsSchema = z.object({
  payment_id: z.string(),
  status: z.enum(PAYMENT_STATUSES),
  mode: z.enum(['MERCHANT_PAID_PERIODIC', 'CUSTOMER_DUAL_INVOICE']),
  checkout_url: z.string().url().nullable(),
  independent_invoices: z.union([z.literal(1), z.literal(2)]),
  customer_wallet_payments: z.union([z.literal(1), z.literal(2)]),
  fake_single_payment_split: z.literal(false),
  merchant: z.object({
    payment_request: z.string().nullable(),
    payment_hash: z.string().nullable(),
    node_pubkey: z.string().nullable(),
    amount_sats: z.string(),
    status: z.string(),
  }),
  fee: z.object({
    payment_request: z.string().nullable(),
    payment_hash: z.string().nullable(),
    node_pubkey: z.string().nullable(),
    amount_sats: z.string(),
    status: z.string(),
    obligation_id: z.string().nullable(),
  }),
});

export type LightningPaymentDetails = z.infer<typeof lightningPaymentDetailsSchema>;

export const settleFeeObligationRequestSchema = z.object({
  memo: z.string().min(1).max(200).optional(),
  expirySeconds: z.number().int().positive().max(604_800).optional(),
});

export type SettleFeeObligationRequest = z.infer<typeof settleFeeObligationRequestSchema>;

export const settleFeeObligationResponseSchema = z.object({
  fee_obligation_id: z.string(),
  amount_sats: z.string(),
  payment_request: z.string(),
  payment_hash: z.string(),
  fee_node_pubkey: z.string(),
  status: z.enum(['OPEN', 'INVOICED', 'PAID', 'CANCELLED', 'WRITTEN_OFF']),
});

export type SettleFeeObligationResponse = z.infer<typeof settleFeeObligationResponseSchema>;

export type PaymentResponse = z.infer<typeof paymentResponseSchema>;

export const listPaymentsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
  apiKeyId: z.string().min(1).optional(),
});

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;

export const listPaymentsResponseSchema = z.object({
  data: z.array(paymentResponseSchema),
  next_cursor: z.string().nullable(),
});

export type ListPaymentsResponse = z.infer<typeof listPaymentsResponseSchema>;

export const cancelPaymentResponseSchema = z.object({
  id: z.string(),
  status: z.enum(PAYMENT_STATUSES),
  previous_status: z.enum(PAYMENT_STATUSES),
});

export type CancelPaymentResponse = z.infer<typeof cancelPaymentResponseSchema>;

export const ledgerEntryPublicSchema = z.object({
  id: z.string(),
  journal_code: z.string(),
  payment_intent_id: z.string().nullable(),
  description: z.string().nullable(),
  created_at: z.string().datetime(),
  lines: z.array(
    z.object({
      account_code: z.string(),
      direction: z.enum(['DEBIT', 'CREDIT']),
      amount_sats: z.string(),
      memo: z.string().nullable(),
    }),
  ),
});

export type LedgerEntryPublic = z.infer<typeof ledgerEntryPublicSchema>;

export const listLedgerEntriesQuerySchema = paginationQuerySchema.extend({
  apiKeyId: z.string().min(1).optional(),
});

export const listFeeObligationsQuerySchema = z.object({
  apiKeyId: z.string().min(1).optional(),
});

export type ListFeeObligationsQuery = z.infer<typeof listFeeObligationsQuerySchema>;

export const reconciliationByApiKeyBusinessSchema = z.object({
  apiKeyId: z.string().nullable(),
  keyPrefix: z.string().nullable(),
  label: z.string().nullable(),
  businessName: z.string().nullable(),
  paymentCount: z.number().int().nonnegative(),
  settledMerchantMsat: z.string(),
  feeObligationMsat: z.string(),
  settledFeeMsat: z.string(),
  discrepancyMsat: z.string(),
  status: z.enum(['CLEAN', 'DISCREPANCIES_FOUND']),
});

export type ReconciliationByApiKeyBusiness = z.infer<typeof reconciliationByApiKeyBusinessSchema>;

export const reconciliationByApiKeyResponseSchema = z.object({
  businesses: z.array(reconciliationByApiKeyBusinessSchema),
  allBusinesses: reconciliationByApiKeyBusinessSchema,
});

export type ReconciliationByApiKeyResponse = z.infer<typeof reconciliationByApiKeyResponseSchema>;

export const listLedgerEntriesResponseSchema = z.object({
  data: z.array(ledgerEntryPublicSchema),
  next_cursor: z.string().nullable(),
});

export type ListLedgerEntriesResponse = z.infer<typeof listLedgerEntriesResponseSchema>;
