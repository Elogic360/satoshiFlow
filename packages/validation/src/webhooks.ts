import { WEBHOOK_EVENT_TYPES } from '@satoshiflow/contracts';
import { z } from 'zod';

export const createWebhookEndpointSchema = z.object({
  url: z.string().url(),
  eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1),
  isActive: z.boolean().default(true),
});

export type CreateWebhookEndpointRequest = z.infer<typeof createWebhookEndpointSchema>;

export const updateWebhookEndpointSchema = z.object({
  url: z.string().url().optional(),
  eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateWebhookEndpointRequest = z.infer<typeof updateWebhookEndpointSchema>;

export const webhookEndpointPublicSchema = z.object({
  id: z.string(),
  url: z.string().url(),
  eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)),
  isActive: z.boolean(),
  /** Secret is returned only on create. */
  secret: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type WebhookEndpointPublic = z.infer<typeof webhookEndpointPublicSchema>;

export const webhookEnvelopeSchema = z.object({
  id: z.string(),
  type: z.enum(WEBHOOK_EVENT_TYPES),
  created_at: z.string().datetime(),
  data: z.record(z.unknown()),
});

export type WebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;
