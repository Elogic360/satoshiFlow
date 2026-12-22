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
      })
      .nullable(),
    lightning: z
      .object({
        merchant_invoice: z.string().nullable(),
        fee_invoice: z.string().nullable(),
        fee_obligation_id: z.string().nullable(),
      })
      .nullable(),
  }),
  checkout_url: z.string().url().nullable(),
  expires_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export type PaymentResponse = z.infer<typeof paymentResponseSchema>;

export const listPaymentsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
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

export const listLedgerEntriesQuerySchema = paginationQuerySchema;

export const listLedgerEntriesResponseSchema = z.object({
  data: z.array(ledgerEntryPublicSchema),
  next_cursor: z.string().nullable(),
});

export type ListLedgerEntriesResponse = z.infer<typeof listLedgerEntriesResponseSchema>;
