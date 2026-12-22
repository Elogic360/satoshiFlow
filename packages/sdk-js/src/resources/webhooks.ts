import type { HttpClient } from '../http.js';
import {
  constructEvent,
  verifyWebhookSignature,
  type ConstructEventOptions,
  type VerifyWebhookSignatureOptions,
} from '../webhooks.js';
import type {
  CreateWebhookEndpointInput,
  WebhookDelivery,
  WebhookDeliveryReplayResult,
  WebhookEndpoint,
  WebhookEnvelope,
} from '../types.js';

export class WebhooksResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreateWebhookEndpointInput): Promise<WebhookEndpoint> {
    return this.http.request<WebhookEndpoint>({
      method: 'POST',
      path: '/v1/webhooks',
      body: input,
      idempotent: false,
    });
  }

  async list(): Promise<{ data: WebhookEndpoint[] }> {
    return this.http.request<{ data: WebhookEndpoint[] }>({
      method: 'GET',
      path: '/v1/webhooks',
    });
  }

  async delete(id: string): Promise<void> {
    await this.http.request<void>({
      method: 'DELETE',
      path: `/v1/webhooks/${encodeURIComponent(id)}`,
      idempotent: false,
    });
  }

  async listDeliveries(): Promise<{ data: WebhookDelivery[] }> {
    return this.http.request<{ data: WebhookDelivery[] }>({
      method: 'GET',
      path: '/v1/webhooks/deliveries',
    });
  }

  async replayDelivery(id: string): Promise<WebhookDeliveryReplayResult> {
    return this.http.request<WebhookDeliveryReplayResult>({
      method: 'POST',
      path: `/v1/webhooks/deliveries/${encodeURIComponent(id)}/replay`,
      idempotent: false,
    });
  }

  verifySignature(
    secret: string,
    rawBody: string,
    signatureHeader: string,
    options?: VerifyWebhookSignatureOptions,
  ): boolean {
    return verifyWebhookSignature(secret, rawBody, signatureHeader, options);
  }

  constructEvent(
    rawBody: string,
    signatureHeader: string,
    secret: string,
    options?: ConstructEventOptions,
  ): WebhookEnvelope {
    return constructEvent(rawBody, signatureHeader, secret, options);
  }
}
