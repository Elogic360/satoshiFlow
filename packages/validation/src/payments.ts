import { FEE_MODES, LIGHTNING_FEE_STRATEGIES, PAYMENT_RAILS } from '@satoshiflow/contracts';
import { z } from 'zod';

export const createPaymentRequestSchema = z.object({
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,8})?$/, 'amount must be a decimal string'),
  currency: z.string().min(3).max(8).default('USD'),
  storeId: z.string().uuid(),
  railPreference: z.enum(PAYMENT_RAILS).default('AUTO'),
  feeMode: z.enum(FEE_MODES).default('CUSTOMER_PAYS'),
  lightningFeeStrategy: z.enum(LIGHTNING_FEE_STRATEGIES).default('MERCHANT_PAID_PERIODIC'),
});

export type CreatePaymentRequest = z.infer<typeof createPaymentRequestSchema>;
