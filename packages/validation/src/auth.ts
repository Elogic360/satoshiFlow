import { z } from 'zod';
import { merchantUserRoleSchema } from './common.js';

export const registerMerchantRequestSchema = z.object({
  merchantName: z.string().min(2).max(120),
  merchantSlug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug must be lowercase kebab-case'),
  email: z.string().email(),
  password: z.string().min(12).max(200),
});

export type RegisterMerchantRequest = z.infer<typeof registerMerchantRequestSchema>;

export const loginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const refreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(1),
});

export type RefreshTokenRequest = z.infer<typeof refreshTokenRequestSchema>;

export const inviteUserRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12).max(200),
  role: merchantUserRoleSchema.default('VIEWER'),
});

export type InviteUserRequest = z.infer<typeof inviteUserRequestSchema>;
