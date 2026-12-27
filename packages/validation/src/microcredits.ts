import { z } from 'zod';

export const createMicroCreditAccountRequestSchema = z.object({
  customerRef: z.string().min(1).max(255),
  apiKeyId: z.string().min(1).optional(),
});

export type CreateMicroCreditAccountRequest = z.infer<
  typeof createMicroCreditAccountRequestSchema
>;

export const createMicroCreditTopupRequestSchema = z.object({
  amountSats: z
    .string()
    .regex(/^\d+$/, 'amountSats must be an integer string')
    .refine((v) => BigInt(v) >= 1n, 'amountSats must be >= 1'),
  memo: z.string().max(500).optional(),
});

export type CreateMicroCreditTopupRequest = z.infer<typeof createMicroCreditTopupRequestSchema>;

export const debitMicroCreditRequestSchema = z.object({
  amountMsats: z
    .string()
    .regex(/^\d+$/, 'amountMsats must be an integer string')
    .refine((v) => BigInt(v) > 0n, 'amountMsats must be > 0'),
  memo: z.string().max(500).optional(),
  paymentIntentId: z.string().min(1).max(128).optional(),
});

export type DebitMicroCreditRequest = z.infer<typeof debitMicroCreditRequestSchema>;
