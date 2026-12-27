import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import { idempotencyKeySchema } from '@satoshiflow/validation';
import { sha256Hex } from '../lib/crypto.js';
import type { AppStore } from '../store/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    idempotencyKey?: string;
    idempotencyRequestHash?: string;
  }
}

export interface IdempotencyPluginOptions {
  store: AppStore;
}

const idempotencyPluginImpl: FastifyPluginAsync<IdempotencyPluginOptions> = async (
  app,
  options,
) => {
  app.addHook('preHandler', async (request) => {
    if (!isIdempotentRoute(request)) {
      return;
    }
    const rawKey = request.headers['idempotency-key'];
    if (typeof rawKey !== 'string' || rawKey.length === 0) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: 'Idempotency-Key header is required',
      });
    }
    const key = idempotencyKeySchema.parse(rawKey);
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {});
    const requestHash = sha256Hex(body);
    request.idempotencyKey = key;
    request.idempotencyRequestHash = requestHash;

    const merchantId = request.auth?.merchantId;
    if (!merchantId) {
      return;
    }
    const scope = idempotencyScope(merchantId, request);
    const existing = await options.store.getIdempotency(scope, key);
    if (!existing) {
      return;
    }
    if (existing.requestHash !== requestHash) {
      throw new SatoshiFlowError({
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Idempotency-Key reused with a different request payload',
        statusCode: 409,
      });
    }
    (request as FastifyRequest & { idempotencyReplay?: { statusCode: number; body: unknown } }).idempotencyReplay =
      {
        statusCode: existing.statusCode,
        body: existing.responseJson,
      };
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const replay = (
      request as FastifyRequest & { idempotencyReplay?: { statusCode: number; body: unknown } }
    ).idempotencyReplay;
    if (replay) {
      reply.code(replay.statusCode);
      return typeof replay.body === 'string' ? replay.body : JSON.stringify(replay.body);
    }

    if (
      !isIdempotentRoute(request) ||
      !request.idempotencyKey ||
      !request.idempotencyRequestHash ||
      !request.auth?.merchantId
    ) {
      return payload;
    }
    if (reply.statusCode < 200 || reply.statusCode >= 300) {
      return payload;
    }

    const scope = idempotencyScope(request.auth.merchantId, request);
    const body =
      typeof payload === 'string'
        ? JSON.parse(payload)
        : payload instanceof Buffer
          ? JSON.parse(payload.toString('utf8'))
          : payload;

    await options.store.putIdempotency({
      scope,
      key: request.idempotencyKey,
      requestHash: request.idempotencyRequestHash,
      responseJson: body,
      statusCode: reply.statusCode,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    return payload;
  });
};

function idempotencyScope(merchantId: string, request: FastifyRequest): string {
  const path = request.url.split('?')[0] ?? '';
  if (path.includes('/microcredits/')) {
    return `merchant:${merchantId}:microcredits`;
  }
  if (path.includes('/installment-plans') && path.includes('/payments')) {
    return `merchant:${merchantId}:installment-payments`;
  }
  if (path.includes('/installment-plans')) {
    return `merchant:${merchantId}:installment-plans`;
  }
  if (path.includes('/subscriptions')) {
    return `merchant:${merchantId}:subscriptions`;
  }
  return `merchant:${merchantId}:payments`;
}

export const idempotencyPlugin = fp(idempotencyPluginImpl, {
  name: 'satoshiflow-idempotency',
  dependencies: ['satoshiflow-auth'],
});

function isIdempotentRoute(request: FastifyRequest): boolean {
  if (request.method !== 'POST') {
    return false;
  }
  const path = request.url.split('?')[0] ?? '';
  if (path === '/v1/payments') {
    return true;
  }
  if (path === '/v1/installment-plans') {
    return true;
  }
  // /v1/microcredits/accounts/:id/topup|debit
  if (/^\/v1\/microcredits\/accounts\/[^/]+\/(topup|debit)$/.test(path)) {
    return true;
  }
  // /v1/installment-plans/:id/payments
  if (/^\/v1\/installment-plans\/[^/]+\/payments$/.test(path)) {
    return true;
  }
  // /v1/subscriptions/:id/renew
  if (/^\/v1\/subscriptions\/[^/]+\/renew$/.test(path)) {
    return true;
  }
  return false;
}

export async function maybeReplayIdempotent(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<boolean> {
  const replay = (
    request as FastifyRequest & { idempotencyReplay?: { statusCode: number; body: unknown } }
  ).idempotencyReplay;
  if (!replay) {
    return false;
  }
  await reply.code(replay.statusCode).send(replay.body);
  return true;
}
