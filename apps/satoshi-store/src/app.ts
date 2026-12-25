import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { listBooks, getBookBySku } from './catalogue.js';
import { loadStoreConfig, type StoreConfig } from './config.js';
import { BookClubService } from './book-club.js';
import { LayawayService } from './layaway.js';
import { OrderService, StoreHttpError } from './orders.js';
import { ReaderService } from './reader.js';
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
  bookClub: BookClubService;
  layaway: LayawayService;
  reader: ReaderService;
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
  const bookClub = new BookClubService(repository, client, {
    cachedPlanId: config.SATOSHIFLOW_BOOK_CLUB_PLAN_ID ?? null,
  });
  const layaway = new LayawayService(repository, client, {
    checkoutBaseUrl: config.SATOSHIFLOW_CHECKOUT_BASE_URL,
  });
  const reader = new ReaderService(repository, client, {
    checkoutBaseUrl: config.SATOSHIFLOW_CHECKOUT_BASE_URL,
  });
  const webhooks = new WebhookService(
    repository,
    orders,
    config.SATOSHIFLOW_WEBHOOK_SECRET,
    config.WEBHOOK_REPLAY_WINDOW_SECONDS,
    { bookClub, layaway },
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

  app.get('/api/book-club/memberships', async () => ({ data: bookClub.list() }));

  app.get<{ Params: { id: string } }>('/api/book-club/memberships/:id', async (request, reply) => {
    const membership = bookClub.get(request.params.id);
    if (!membership) {
      return reply.status(404).send({ error: 'Membership not found', statusCode: 404 });
    }
    return { data: membership };
  });

  app.post<{ Body: { customerEmail?: string; customerRef?: string; nwcUri?: string; mandateId?: string } }>(
    '/api/book-club/subscribe',
    async (request) => ({
      data: await bookClub.subscribe(request.body ?? {}),
    }),
  );

  app.post<{ Params: { id: string } }>('/api/book-club/memberships/:id/refresh', async (request) => ({
    data: await bookClub.refresh(request.params.id),
  }));

  app.post<{ Params: { id: string } }>('/api/book-club/memberships/:id/renew', async (request) => ({
    data: await bookClub.renewInvoice(request.params.id),
  }));

  app.get('/api/layaway', async () => ({ data: layaway.list() }));

  app.get<{ Params: { id: string } }>('/api/layaway/:id', async (request, reply) => {
    const item = layaway.get(request.params.id);
    if (!item) {
      return reply.status(404).send({ error: 'Layaway not found', statusCode: 404 });
    }
    return { data: item };
  });

  app.post<{ Body: { sku: string; customerEmail?: string; customerRef?: string } }>(
    '/api/layaway',
    async (request) => ({ data: await layaway.start(request.body ?? { sku: '' }) }),
  );

  app.post<{ Params: { id: string }; Body: { amountUsd: number } }>(
    '/api/layaway/:id/pay',
    async (request) => ({
      data: await layaway.payPartial(request.params.id, Number(request.body?.amountUsd)),
    }),
  );

  app.post<{ Params: { id: string } }>('/api/layaway/:id/sync', async (request) => ({
    data: await layaway.syncRemote(request.params.id),
  }));

  app.post<{ Body: { customerRef?: string } }>('/api/reader/session', async (request) => ({
    data: await reader.ensureAccount(request.body?.customerRef),
  }));

  app.post<{ Body: { customerRef: string; amountSats: string } }>(
    '/api/reader/topup',
    async (request) => ({
      data: await reader.topup(request.body.customerRef, request.body.amountSats),
    }),
  );

  app.post<{ Body: { customerRef: string; sku: string; chapterId: string } }>(
    '/api/reader/read',
    async (request) => ({
      data: await reader.readChapter(
        request.body.customerRef,
        request.body.sku,
        request.body.chapterId,
      ),
    }),
  );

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
    bookClub,
    layaway,
    reader,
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
