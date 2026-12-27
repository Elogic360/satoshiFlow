import { z } from 'zod';
import { apiKeyScopeSchema } from './common.js';

export const createApiKeyRequestSchema = z
  .object({
    /** Back-compat alias for `label`. */
    name: z.string().min(1).max(120).optional(),
    label: z.string().min(1).max(120).optional(),
    businessName: z.string().min(1).max(120).optional(),
    scopes: z.array(apiKeyScopeSchema).min(1),
    isLive: z.boolean().default(false),
    expiresAt: z.string().datetime().optional(),
  })
  .transform((value) => ({
    ...value,
    label: value.label ?? value.name,
  }));

export type CreateApiKeyRequest = z.infer<typeof createApiKeyRequestSchema>;

export const apiKeyPublicSchema = z.object({
  id: z.string(),
  prefix: z.string(),
  label: z.string().nullable(),
  businessName: z.string().nullable(),
  scopes: z.array(apiKeyScopeSchema),
  isLive: z.boolean(),
  revokedAt: z.string().datetime().nullable(),
  lastUsedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type ApiKeyPublic = z.infer<typeof apiKeyPublicSchema>;

export const apiKeyIdQuerySchema = z.object({
  apiKeyId: z.string().min(1).optional(),
});

export type ApiKeyIdQuery = z.infer<typeof apiKeyIdQuerySchema>;
