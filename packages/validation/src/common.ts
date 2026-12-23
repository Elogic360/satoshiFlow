import { z } from 'zod';

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.unknown()).optional(),
    request_id: z.string().optional(),
  }),
});

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const paginationQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9._~-]+$/, 'Idempotency-Key must be URL-safe');

export const API_KEY_SCOPES = [
  'payments:read',
  'payments:write',
  'webhooks:manage',
  'wallets:manage',
  'ledger:read',
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const apiKeyScopeSchema = z.enum(API_KEY_SCOPES);

export const MERCHANT_USER_ROLES = [
  'OWNER',
  'ADMIN',
  'FINANCE',
  'DEVELOPER',
  'VIEWER',
] as const;

export type MerchantUserRole = (typeof MERCHANT_USER_ROLES)[number];

export const merchantUserRoleSchema = z.enum(MERCHANT_USER_ROLES);

/** Role → allowed API key scopes (also used for JWT RBAC checks). */
export const ROLE_PERMISSIONS: Readonly<Record<MerchantUserRole, readonly ApiKeyScope[]>> = {
  OWNER: API_KEY_SCOPES,
  ADMIN: API_KEY_SCOPES,
  FINANCE: ['payments:read', 'ledger:read', 'webhooks:manage'],
  DEVELOPER: [
    'payments:read',
    'payments:write',
    'webhooks:manage',
    'wallets:manage',
    'ledger:read',
  ],
  VIEWER: ['payments:read', 'ledger:read'],
};

export function roleHasScope(role: MerchantUserRole, scope: ApiKeyScope): boolean {
  return ROLE_PERMISSIONS[role].includes(scope);
}
