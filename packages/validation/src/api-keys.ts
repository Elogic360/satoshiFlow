import { z } from 'zod';
import { apiKeyScopeSchema } from './common.js';

export const createApiKeyRequestSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  scopes: z.array(apiKeyScopeSchema).min(1),
  isLive: z.boolean().default(false),
  expiresAt: z.string().datetime().optional(),
});

export type CreateApiKeyRequest = z.infer<typeof createApiKeyRequestSchema>;

export const apiKeyPublicSchema = z.object({
  id: z.string(),
  prefix: z.string(),
  scopes: z.array(apiKeyScopeSchema),
  isLive: z.boolean(),
  revokedAt: z.string().datetime().nullable(),
  lastUsedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type ApiKeyPublic = z.infer<typeof apiKeyPublicSchema>;
