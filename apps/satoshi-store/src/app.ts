import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { listBooks, getBookBySku } from './catalogue.js';
import { loadStoreConfig, type StoreConfig } from './config.js';
import { OrderService, StoreHttpError } from './orders.js';
import { StoreRepository } from './repository.js';
import { WebhookService } from './webhooks.js';
import type { CreateOrderInput } from './types.js';

export interface BuildStoreAppOptions {
  config?: StoreConfig;
  repository?: StoreRepository;
  client?: SatoshiFlowClient;
  fetchImpl?: typeof fetch;
  logger?: boolean | object;
  serveStatic?: boolean;
}

export interface StoreAppServices {
  config: StoreConfig;
  repository: StoreRepository;
  orders: OrderService;
  webhooks: WebhookService;
  client: SatoshiFlowClient;
}

export async function buildStoreApp(
  options: BuildStoreAppOptions = {},
): Promise<FastifyInstance & { storeServices: StoreAppServices }> {
  const config = options.config ?? loadStoreConfig();
  const repository =
    options.repository ?? new StoreRepository(config.SATOSHI_STORE_DATA_FILE ?? null);

  const client =
    options.client ??
    new SatoshiFlowClient({
      baseUrl: config.SATOSHIFLOW_API_URL,
      apiKey: config.SATOSHIFLOW_API_KEY,
      allowMismatchedKey: true,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });

  const orders = new OrderService(repository, client, {
    publicUrl: config.SATOSHI_STORE_PUBLIC_URL,
    checkoutBaseUrl: config.SATOSHIFLOW_CHECKOUT_BASE_URL,
  });
  const webhooks = new WebhookService(
    repository,
    orders,
    config.SATOSHIFLOW_WEBHOOK_SECRET,
    config.WEBHOOK_REPLAY_WINDOW_SECONDS,
  );

  const app = Fastify({
    logger: options.logger ?? false,
    // Preserve raw body for HMAC verification
  });

  await app.register(cors, { origin: true });

  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body, done) => {
      const raw = typeof body === 'string' ? body : body.toString('utf8');
      (request as { rawBody?: string }).rawBody = raw;
      if (!raw) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(raw) as unknown);
      } catch (error) {
        done(error as Error, undefined);
      }
    },
  );

  app.setErrorHandler((error: Error, _request, reply) => {
    if (error instanceof StoreHttpError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        statusCode: error.statusCode,
      });
    }
    const statusCode =
      'statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    return reply.status(statusCode).send({
      error: error.message || 'Internal error',
      statusCode,
    });
  });

  app.get('/health', async () => ({
    ok: true,
    service: 'satoshi-store',
    boundary: 'public-api-only',
  }));

  app.get('/api/books', async () => ({ data: listBooks() }));

  app.get<{ Params: { sku: string } }>('/api/books/:sku', async (request, reply) => {
    const book = getBookBySku(request.params.sku);
    if (!book) {
      return reply.status(404).send({ error: 'Book not found', statusCode: 404 });
    }
    return { data: book };
  });

  app.post<{ Body: CreateOrderInput }>('/api/orders', async (request) => {
    const body = request.body ?? { items: [] };
    const order = await orders.create({
      items: Array.isArray(body.items) ? body.items : [],
      ...(typeof body.customerEmail === 'string' ? { customerEmail: body.customerEmail } : {}),
      ...(body.railPreference ? { railPreference: body.railPreference } : {}),
    });
    return { data: order };
  });

  app.get('/api/orders', async () => ({ data: orders.list() }));

  app.get<{ Params: { id: string } }>('/api/orders/:id', async (request, reply) => {
    const order = orders.get(request.params.id);
    if (!order) {
      return reply.status(404).send({ error: 'Order not found', statusCode: 404 });
    }
    return { data: order };
  });

  app.get<{ Params: { id: string } }>('/api/orders/:id/download', async (request) => {
    return { data: orders.getDownload(request.params.id) };
  });

  app.get('/api/webhooks/log', async () => ({
    data: repository.listWebhookAudit(100),
  }));

  app.post('/api/webhooks/satoshiflow', async (request, reply) => {
    const rawBody =
      (request as { rawBody?: string }).rawBody ??
      (typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {}));
    const signatureHeader = headerValue(request.headers['x-satoshiflow-signature']);
    const result = webhooks.processRawBody(rawBody, signatureHeader);
    return reply.status(200).send({ received: true, ...result });
  });

  const serveStatic = options.serveStatic !== false;
  const publicDir = resolvePublicDir();
  if (serveStatic && publicDir && existsSync(publicDir)) {
    await app.register(fastifyStatic, {
      root: publicDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url === '/health') {
        return reply.status(404).send({ error: 'Not found', statusCode: 404 });
      }
      return reply.sendFile('index.html');
    });
  }

  const storeServices: StoreAppServices = {
    config,
    repository,
    orders,
    webhooks,
    client,
  };
  const decorated = app as unknown as FastifyInstance & { storeServices: StoreAppServices };
  decorated.storeServices = storeServices;
  return decorated;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function resolvePublicDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, 'public'),
    join(here, '../public'),
    join(here, '../dist/public'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return existsSync(join(here, '../dist/public')) ? join(here, '../dist/public') : null;
}
