import {
  BILLING_INTERVALS,
  BILLING_PLAN_KINDS,
  FX_POLICIES,
  MANDATE_PERIODS,
} from '@satoshiflow/contracts';
import { z } from 'zod';

const positiveIntString = z
  .string()
  .regex(/^[0-9]+$/, 'must be a non-negative integer string')
  .refine((v) => BigInt(v) >= 0n, 'must be >= 0');

const positiveMsatString = z
  .string()
  .regex(/^[0-9]+$/, 'must be a positive integer string')
  .refine((v) => BigInt(v) > 0n, 'must be > 0');

export const createBillingPlanSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  kind: z.enum(BILLING_PLAN_KINDS),
  interval: z.enum(BILLING_INTERVALS).optional(),
  amountMinor: positiveIntString,
  currency: z.string().min(3).max(10),
  defaultFxPolicy: z.enum(FX_POLICIES).optional(),
  gracePeriodDays: z.number().int().min(0).max(90).optional(),
  metadata: z.record(z.unknown()).optional(),
}).superRefine((val, ctx) => {
  if (val.kind === 'RECURRING' && !val.interval) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'interval is required for RECURRING plans',
      path: ['interval'],
    });
  }
});

export type CreateBillingPlanRequest = z.infer<typeof createBillingPlanSchema>;

export const updateBillingPlanSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  active: z.boolean().optional(),
  gracePeriodDays: z.number().int().min(0).max(90).optional(),
  defaultFxPolicy: z.enum(FX_POLICIES).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type UpdateBillingPlanRequest = z.infer<typeof updateBillingPlanSchema>;

export const createMandateSchema = z.object({
  customerRef: z.string().min(1).max(255),
  /** nostr+walletconnect:// URI — accepted once, stored as vault ref only. */
  nwcUri: z.string().min(20).max(4000),
  maxAmountMsat: positiveMsatString,
  period: z.enum(MANDATE_PERIODS).optional(),
  expiresAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateMandateRequest = z.infer<typeof createMandateSchema>;

export const createSubscriptionSchema = z.object({
  planId: z.string().min(1),
  customerRef: z.string().min(1).max(255),
  mandateId: z.string().min(1).optional(),
  trialDays: z.number().int().min(0).max(365).optional(),
  metadata: z.record(z.unknown()).optional(),
  apiKeyId: z.string().min(1).optional(),
});

export type CreateSubscriptionRequest = z.infer<typeof createSubscriptionSchema>;

export const renewSubscriptionSchema = z.object({
  /** When true, create invoice / attempt NWC; when false, preview only. */
  preview: z.boolean().optional().default(false),
});

export type RenewSubscriptionRequest = z.infer<typeof renewSubscriptionSchema>;

export const createInstallmentPlanSchema = z.object({
  planId: z.string().min(1).optional(),
  customerRef: z.string().min(1).max(255),
  targetAmountMinor: positiveIntString,
  currency: z.string().min(3).max(10),
  fxPolicy: z.enum(FX_POLICIES).optional(),
  /** Required for FIXED_CRYPTO_TARGET; computed for FIAT_PEGGED_DYNAMIC when omitted. */
  targetMsat: positiveMsatString.optional(),
  expiresAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
  apiKeyId: z.string().min(1).optional(),
});

export const listSubscriptionsQuerySchema = z.object({
  status: z
    .enum(['ACTIVE', 'TRIALING', 'PAST_DUE', 'PAUSED', 'CANCELLED', 'EXPIRED'])
    .optional(),
  apiKeyId: z.string().min(1).optional(),
});

export type ListSubscriptionsQuery = z.infer<typeof listSubscriptionsQuerySchema>;

export const listInstallmentPlansQuerySchema = z.object({
  status: z.enum(['OPEN', 'PARTIALLY_PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED']).optional(),
  apiKeyId: z.string().min(1).optional(),
});

export type ListInstallmentPlansQuery = z.infer<typeof listInstallmentPlansQuerySchema>;

export type CreateInstallmentPlanRequest = z.infer<typeof createInstallmentPlanSchema>;

export const createInstallmentPaymentSchema = z.object({
  /** Arbitrary partial amount in fiat minor units (e.g. cents). */
  amountMinor: positiveIntString.optional(),
  /** Or explicit msat amount for FIXED_CRYPTO_TARGET. */
  amountMsat: positiveMsatString.optional(),
  /** When true, use next scheduled equal instalment from plan metadata if present. */
  scheduledNext: z.boolean().optional(),
  metadata: z.record(z.unknown()).optional(),
}).superRefine((val, ctx) => {
  if (!val.amountMinor && !val.amountMsat && !val.scheduledNext) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'amountMinor, amountMsat, or scheduledNext is required',
    });
  }
});

export type CreateInstallmentPaymentRequest = z.infer<typeof createInstallmentPaymentSchema>;

export const recordInstallmentSettlementSchema = z.object({
  installmentPaymentId: z.string().min(1),
  paymentIntentId: z.string().min(1).optional(),
  amountMsat: positiveMsatString,
  amountMinor: positiveIntString.optional(),
  evidenceId: z.string().min(1),
  /** Expected optimistic version for concurrency control. */
  expectedVersion: z.number().int().min(0).optional(),
});

export type RecordInstallmentSettlementRequest = z.infer<
  typeof recordInstallmentSettlementSchema
>;
