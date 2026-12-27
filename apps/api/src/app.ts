import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig, parseCorsAllowedOrigins, type AppConfig } from '@satoshiflow/config';
import { SatoshiFlowError, SimulationDisabledError } from '@satoshiflow/contracts';
import {
  CORRELATION_ID_HEADER,
  REQUEST_ID_HEADER,
  bindCorrelationId,
  bitcoinNetworkToChain,
  buildPinoRedactOptions,
  metrics,
  resolveRequestId,
} from '@satoshiflow/observability';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  apiKeyIdQuerySchema,
  createApiKeyRequestSchema,
  createBillingPlanSchema,
  createInstallmentPaymentSchema,
  createInstallmentPlanSchema,
  createMandateSchema,
  createMicroCreditAccountRequestSchema,
  createMicroCreditTopupRequestSchema,
  createPaymentRequestSchema,
  createSubscriptionSchema,
  createWebhookEndpointSchema,
  debitMicroCreditRequestSchema,
  inviteUserRequestSchema,
  lightningWalletConfigSchema,
  listFeeObligationsQuerySchema,
  listInstallmentPlansQuerySchema,
  listLedgerEntriesQuerySchema,
  listPaymentsQuerySchema,
  listSubscriptionsQuerySchema,
  loginRequestSchema,
  onchainWalletConfigSchema,
  recordInstallmentSettlementSchema,
  refreshTokenRequestSchema,
  registerMerchantRequestSchema,
  renewSubscriptionSchema,
  settleFeeObligationRequestSchema,
  updateBillingPlanSchema,
  updateWebhookEndpointSchema,
} from '@satoshiflow/validation';
import { encryptAesGcm, hashPassword } from './lib/crypto.js';
import { sendError } from './errors.js';
import { getHealthStatus, getReadinessStatus } from './health.js';
import { authPlugin } from './plugins/auth.js';
import { idempotencyPlugin, maybeReplayIdempotent } from './plugins/idempotency.js';
import { ApiKeyService, toPublicApiKey } from './services/api-keys.js';
import { AuthService } from './services/auth.js';
import {
  ExchangeRateService,
  HttpExchangeRateProvider,
  MemoryRateCache,
  MockExchangeRateProvider,
  type ExchangeRateProvider,
} from './services/exchange-rate.js';
import { PaymentService } from './services/payments.js';
import { MicroCreditService } from './services/microcredits.js';
import { BillingPlanService } from './services/plans.js';
import { MandateService } from './services/mandates.js';
import { SubscriptionService } from './services/subscriptions.js';
import { InstallmentService } from './services/installments.js';
import { BitcoinRailService } from './services/bitcoin-rail.js';
import {
  buildLndNodeClient,
  LightningRailService,
} from './services/lightning-rail.js';
import { WebhookService, type WebhookDeliveryJob } from './services/webhooks.js';
import { PaymentRouter } from './services/payment-router.js';
import { CheckoutEventBus } from './services/event-bus.js';
import { OutboxWriter } from './services/outbox-writer.js';
import { ReconciliationEngine } from './services/reconciliation-engine.js';
import { ReconciliationByApiKeyService } from './services/reconciliation-by-api-key.js';
import {
  resolveApiKeyAttribution,
  resolveListApiKeyFilter,
  resolveViewerApiKeyId,
} from './lib/api-key-attribution.js';
import { registerCheckoutRoutes } from './routes/checkout-events.js';
import { MemoryStore } from './store/memory-store.js';
import { createLiveProbes, type LiveProbeHandles } from './readiness-probes.js';
import type { AppStore } from './store/types.js';
import type { Queue } from 'bullmq';
import { buildOpenApiDocument } from './openapi.js';
import {
  assertLeastPrivilegeCredentials,
  BitcoinRpcClient,
  type LightningNodeClient,
} from '@satoshiflow/blockchain';
import { readOptionalTlsCertPem } from './lib/lnd-tls.js';
import { z } from 'zod';

export interface BuildAppOptions {
  store?: AppStore;
  config?: AppConfig;
  exchangeRateProvider?: ExchangeRateProvider;
  webhookQueue?: Queue<WebhookDeliveryJob> | null;
  onchainWatchQueue?: Queue | null;
  lightningWatchQueue?: Queue | null;
  bitcoinRpc?: BitcoinRpcClient | null;
  /** Injected Lightning fee node (tests / lab). */
  lightningFeeNode?: LightningNodeClient | null;
  /** Injected merchant Lightning node override (tests / lab). */
  lightningMerchantNode?: LightningNodeClient | null;
  eventBus?: CheckoutEventBus | null;
  logger?: boolean | object;
  /** Override live dependency probes (tests inject healthy pings). */
  pingPostgres?: () => Promise<boolean>;
  pingRedis?: () => Promise<boolean>;
}

export interface AppServices {
  store: AppStore;
  auth: AuthService;
  apiKeys: ApiKeyService;
  payments: PaymentService;
  microcredits: MicroCreditService;
  plans: BillingPlanService;
  mandates: MandateService;
  subscriptions: SubscriptionService;
  installments: InstallmentService;
  paymentRouter: PaymentRouter;
  bitcoinRail: BitcoinRailService;
  lightningRail: LightningRailService;
  webhooks: WebhookService;
  outboxWriter: OutboxWriter;
  eventBus: CheckoutEventBus;
  reconciliation: ReconciliationEngine;
  reconciliationByApiKey: ReconciliationByApiKeyService;
  rates: ExchangeRateService;
  config: AppConfig;
}
export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance & { services: AppServices }> {
  const config =
    options.config ??
    loadConfig({
      relaxForTests: true,
      source: {
        ...process.env,
        JWT_ACCESS_SECRET: process.env['JWT_ACCESS_SECRET'] ?? 'test-access-secret-change-me',
        JWT_REFRESH_SECRET: process.env['JWT_REFRESH_SECRET'] ?? 'test-refresh-secret-change-me',
        API_KEY_PEPPER: process.env['API_KEY_PEPPER'] ?? 'test-api-key-pepper',
        DATA_ENCRYPTION_KEY:
          process.env['DATA_ENCRYPTION_KEY'] ??
          '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        SESSION_SECRET: process.env['SESSION_SECRET'] ?? 'test-session-secret',
      },
    });

  const store = options.store ?? new MemoryStore();
  const accessSecret = config.env.JWT_ACCESS_SECRET ?? config.env.SESSION_SECRET ?? 'dev-access';
  const refreshSecret = config.env.JWT_REFRESH_SECRET ?? accessSecret;
  const pepper = config.env.API_KEY_PEPPER ?? 'dev-pepper';
  const encryptionKey =
    config.env.DATA_ENCRYPTION_KEY ??
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const auth = new AuthService(store, accessSecret, refreshSecret);
  const apiKeys = new ApiKeyService(store, pepper);

  const provider =
    options.exchangeRateProvider ??
    (config.env.BTC_USD_RATE_PROVIDER_URL
      ? new HttpExchangeRateProvider(config.env.BTC_USD_RATE_PROVIDER_URL)
      : new MockExchangeRateProvider());

  if (config.isProduction && provider instanceof MockExchangeRateProvider) {
    throw new Error('Mock exchange rate provider is forbidden in production/mainnet');
  }

  const rates = new ExchangeRateService(
    provider,
    new MemoryRateCache(),
    config.env.EXCHANGE_RATE_STALE_TTL_SECONDS,
  );
  const bitcoinRpc =
    options.bitcoinRpc !== undefined
      ? options.bitcoinRpc
      : config.env.BITCOIN_RPC_PASSWORD !== 'CHANGE_ME'
        ? new BitcoinRpcClient({
            url: config.env.BITCOIN_RPC_URL,
            user: config.env.BITCOIN_RPC_USER,
            password: config.env.BITCOIN_RPC_PASSWORD,
            wallet: config.env.BITCOIN_WATCH_WALLET_NAME,
          })
        : null;

  const bitcoinRail = new BitcoinRailService(store, {
    rpc: bitcoinRpc,
    feeDescriptor: config.env.SATOSHIFLOW_ONCHAIN_FEE_DESCRIPTOR ?? null,
    requiredConfirmations: config.env.BITCOIN_REQUIRED_CONFIRMATIONS,
    minOnchainFeeSats: BigInt(config.env.SATOSHIFLOW_MIN_ONCHAIN_FEE_SATS),
    watchQueue: options.onchainWatchQueue ?? null,
  });

  const feeNode =
    options.lightningFeeNode !== undefined
      ? options.lightningFeeNode
      : resolveFeeNodeFromEnv(config);
  const merchantTlsCertPem = readOptionalTlsCertPem(config.env.LND_TLS_CERT_PATH);
  const lightningRail = new LightningRailService(store, {
    feeNode,
    encryptionKey,
    invoiceExpirySeconds: 3600,
    watchQueue: options.lightningWatchQueue ?? null,
    labMerchantNode: options.lightningMerchantNode ?? null,
    ...(merchantTlsCertPem !== undefined ? { tlsCertPem: merchantTlsCertPem } : {}),
    rejectUnauthorized: config.env.LND_TLS_REJECT_UNAUTHORIZED,
  });

  const payments = new PaymentService(
    store,
    rates,
    {
      feeBps: config.env.SATOSHIFLOW_FEE_BPS,
      minOnchainFeeSats: BigInt(config.env.SATOSHIFLOW_MIN_ONCHAIN_FEE_SATS),
      checkoutBaseUrl: config.env.CHECKOUT_BASE_URL,
      requiredConfirmations: config.env.BITCOIN_REQUIRED_CONFIRMATIONS,
    },
    bitcoinRail,
    lightningRail,
  );
  const microcredits = new MicroCreditService(store, payments);
  const webhooks = new WebhookService(store, options.webhookQueue ?? null);
  const outboxWriter = new OutboxWriter(store, options.webhookQueue ?? null);
  const plans = new BillingPlanService(store);
  const mandates = new MandateService(store, outboxWriter);
  const subscriptions = new SubscriptionService(store, payments, outboxWriter, mandates, {
    allowSimulatedNwc: !config.isProduction,
    deploymentEnvironment: config.env.SATOSHIFLOW_ENV,
  });
  const installments = new InstallmentService(store, payments, outboxWriter, rates);
  const eventBus = options.eventBus ?? new CheckoutEventBus();
  await eventBus.connect();
  const paymentRouter = new PaymentRouter(store, payments, eventBus, outboxWriter);
  const reconciliationByApiKey = new ReconciliationByApiKeyService(store);
  const reconciliation = new ReconciliationEngine({
    store,
    bitcoinRpc,
    feeLightningNode: feeNode,
    resolveMerchantLightningNode: async (payment) => {
      if (options.lightningMerchantNode) {
        return options.lightningMerchantNode;
      }
      void payment;
      return null;
    },
  });

  const app = Fastify({
    logger:
      options.logger === undefined
        ? {
            level: config.env.NODE_ENV === 'test' ? 'silent' : 'info',
            redact: buildPinoRedactOptions(),
          }
        : options.logger,
    genReqId: (req) =>
      resolveRequestId(req.headers[REQUEST_ID_HEADER], req.headers[CORRELATION_ID_HEADER]),
    requestIdHeader: REQUEST_ID_HEADER,
  });

  await app.register(helmet, { global: true });

  const corsOrigins = parseCorsAllowedOrigins(config.env);
  await app.register(cors, {
    origin: (origin, cb) => {
      // Non-browser / same-origin tools send no Origin header.
      if (!origin) {
        cb(null, true);
        return;
      }
      cb(null, corsOrigins.includes(origin));
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Request-Id',
      'X-Correlation-Id',
      'X-Api-Key',
    ],
    exposedHeaders: [
      'X-Request-Id',
      'X-Correlation-Id',
      'Retry-After',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
    ],
    credentials: false,
    maxAge: 600,
  });
  await app.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
  });

  await app.register(authPlugin, { authService: auth, apiKeyService: apiKeys });
  await app.register(idempotencyPlugin, { store });

  app.addHook('onRequest', async (request, reply) => {
    bindCorrelationId(request.id);
    reply.header(REQUEST_ID_HEADER, request.id);
    reply.header(CORRELATION_ID_HEADER, request.id);
    (request as { __metricsStart?: bigint }).__metricsStart = process.hrtime.bigint();
  });

  app.addHook('onResponse', async (request, reply) => {
    const start = (request as { __metricsStart?: bigint }).__metricsStart;
    const durationSeconds =
      start !== undefined ? Number(process.hrtime.bigint() - start) / 1e9 : 0;
    const route = (request.routeOptions?.url as string | undefined) ?? 'unmatched';
    metrics.recordHttpRequest(request.method, route, reply.statusCode, durationSeconds);
  });

  app.setErrorHandler((error, request, reply) => sendError(reply, request, error));

  // --- Health: /healthz (liveness) + /readyz (readiness) + legacy aliases ---
  app.get('/healthz', async () => getHealthStatus());
  app.get('/health/live', async () => getHealthStatus());
  app.get('/health', async () => getHealthStatus());

  const useLiveProbes = config.env.NODE_ENV !== 'test' && !options.pingPostgres && !options.pingRedis;
  let liveProbes: LiveProbeHandles | null = null;
  if (useLiveProbes) {
    liveProbes = createLiveProbes({
      databaseUrl: config.env.DATABASE_URL,
      redisUrl: config.env.REDIS_URL,
    });
  }

  const runReadiness = async () =>
    getReadinessStatus({
      pingStore: options.pingPostgres ?? (liveProbes ? liveProbes.pingPostgres : () => store.ping()),
      pingRedis: options.pingRedis ?? (liveProbes ? liveProbes.pingRedis : async () => true),
      bitcoinRpcInfo: bitcoinRpc
        ? async () => {
            const info = await bitcoinRpc.getblockchaininfo();
            return { chain: info.chain };
          }
        : null,
      requireBitcoinRpc: config.isProduction,
      expectedBitcoinChain: bitcoinNetworkToChain(config.env.BITCOIN_NETWORK),
      bitcoinRpcTimeoutMs: 3_000,
    });

  const legacyReady = (result: Awaited<ReturnType<typeof runReadiness>>) => {
    const byName = Object.fromEntries(result.checks.map((check) => [check.name, check.status === 'ok']));
    return {
      status: result.status === 'ready' ? 'ready' : 'not_ready',
      checks: {
        store: byName['postgres'] === true,
        postgres: byName['postgres'] === true,
        redis: byName['redis'] === true,
      },
    };
  };

  app.get('/readyz', async (_req, reply) => {
    const result = await runReadiness();
    if (result.status !== 'ready') {
      return reply.status(503).send(result);
    }
    return result;
  });
  app.get('/health/ready', async (_req, reply) => {
    const result = await runReadiness();
    const body = legacyReady(result);
    if (result.status !== 'ready') {
      return reply.status(503).send(body);
    }
    return body;
  });
  app.get('/ready', async (_req, reply) => {
    const result = await runReadiness();
    if (result.status !== 'ready') {
      return reply.status(503).send({ status: 'not_ready' });
    }
    return { status: 'ready' };
  });

  app.get('/metrics', async (request, reply) => {
    const requiredToken = config.env.METRICS_SCRAPE_TOKEN;
    if (requiredToken) {
      const header = request.headers.authorization;
      const presented =
        typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!safeEqual(presented, requiredToken)) {
        return reply.status(401).send({
          error: { code: 'UNAUTHORIZED', message: 'Metrics scrape token required', request_id: request.id },
        });
      }
    } else if (config.isProduction) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Metrics scrape token required', request_id: request.id },
      });
    }
    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    return metrics.renderPrometheus();
  });

  app.get('/openapi.json', async () => buildOpenApiDocument());
  app.get('/v1/openapi.json', async () => buildOpenApiDocument());

  // --- Auth ---
  app.post('/v1/merchants/register', async (request, reply) => {
    const body = registerMerchantRequestSchema.parse(request.body);
    const result = await auth.register(body);
    return reply.status(201).send({
      merchant: {
        id: result.merchant.id,
        name: result.merchant.name,
        slug: result.merchant.slug,
      },
      user: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
      },
      tokens: result.tokens,
    });
  });

  app.post('/v1/auth/login', async (request) => {
    const body = loginRequestSchema.parse(request.body);
    const result = await auth.login(body.email, body.password);
    return {
      merchant: {
        id: result.merchant.id,
        name: result.merchant.name,
        slug: result.merchant.slug,
      },
      user: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
      },
      tokens: result.tokens,
    };
  });

  app.post('/v1/auth/refresh', async (request) => {
    const body = refreshTokenRequestSchema.parse(request.body);
    return auth.refresh(body.refreshToken);
  });

  app.post('/v1/users', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request, reply) => {
    if (request.auth?.role && request.auth.role !== 'OWNER' && request.auth.role !== 'ADMIN') {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: 'Only OWNER or ADMIN can invite users',
      });
    }
    const body = inviteUserRequestSchema.parse(request.body);
    const passwordHash = await hashPassword(body.password);
    try {
      const user = await store.createUser({
        merchantId: request.auth!.merchantId,
        email: body.email,
        passwordHash,
        role: body.role,
      });
      return reply.status(201).send({
        id: user.id,
        email: user.email,
        role: user.role,
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'CONFLICT') {
        throw new SatoshiFlowError({
          code: 'CONFLICT',
          message: error instanceof Error ? error.message : 'Conflict',
        });
      }
      throw error;
    }
  });

  // --- API Keys ---
  app.post('/v1/api-keys', {
    preHandler: [app.authenticate],
  }, async (request, reply) => {
    auth.assertScope(request.auth!, 'wallets:manage');
    if (request.auth?.role === 'VIEWER' || request.auth?.role === 'FINANCE') {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: 'Insufficient role for API key management',
      });
    }
    const body = createApiKeyRequestSchema.parse(request.body);
    const { record, secret } = await apiKeys.create(request.auth!.merchantId, {
      scopes: body.scopes,
      isLive: body.isLive,
      label: body.label ?? null,
      businessName: body.businessName ?? null,
      ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt } : {}),
    });
    return reply.status(201).send({ ...toPublicApiKey(record), secret });
  });

  app.get('/v1/api-keys', {
    preHandler: [app.authenticate],
  }, async (request) => {
    auth.assertScope(request.auth!, 'wallets:manage');
    const keys = await apiKeys.list(request.auth!.merchantId);
    return { data: keys.map(toPublicApiKey) };
  });

  app.delete('/v1/api-keys/:id', {
    preHandler: [app.authenticate],
  }, async (request) => {
    auth.assertScope(request.auth!, 'wallets:manage');
    const { id } = request.params as { id: string };
    const revoked = await apiKeys.revoke(request.auth!.merchantId, id);
    return toPublicApiKey(revoked);
  });

  // --- Wallets ---
  app.put('/v1/wallets/onchain', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request) => {
    const body = onchainWalletConfigSchema.parse(request.body);
    const wallet = await store.upsertWalletConfig(request.auth!.merchantId, {
      onchainDescriptor: body.descriptor,
      onchainNetwork: body.network,
      preferredScriptType: body.preferredScriptType,
    });
    return walletPublic(wallet);
  });

  app.put('/v1/wallets/lightning', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request) => {
    const body = lightningWalletConfigSchema.parse(request.body);
    assertLeastPrivilegeCredentials({
      implementation: body.implementation,
      credential: body.credentialHex,
      credentialLabel: body.credentialLabel ?? 'merchant-scoped-credential',
      declaredPermissions: body.allowedScopes,
    });
    const encrypted = encryptAesGcm(body.credentialHex, encryptionKey);
    const wallet = await store.upsertWalletConfig(request.auth!.merchantId, {
      lightningNodePubkey: body.nodePubkey,
      lightningEndpoint: body.endpoint,
      lightningTlsCertFingerprint: body.tlsCertFingerprint ?? null,
      lightningSecretRef: encrypted,
      lightningImplementation: body.implementation,
    });
    return walletPublic(wallet);
  });

  app.get('/v1/wallets', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request, reply) => {
    const wallet = await store.getWalletConfig(request.auth!.merchantId);
    if (!wallet) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Wallet config not found', request_id: request.id },
      });
    }
    return walletPublic(wallet);
  });

  // Contract aliases
  app.post('/v1/wallets/onchain', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request) => {
    const body = onchainWalletConfigSchema.parse(request.body);
    const wallet = await store.upsertWalletConfig(request.auth!.merchantId, {
      onchainDescriptor: body.descriptor,
      onchainNetwork: body.network,
      preferredScriptType: body.preferredScriptType,
    });
    return walletPublic(wallet);
  });

  app.post('/v1/wallets/lightning', {
    preHandler: [app.authenticate, app.requireScope('wallets:manage')],
  }, async (request) => {
    const body = lightningWalletConfigSchema.parse(request.body);
    assertLeastPrivilegeCredentials({
      implementation: body.implementation,
      credential: body.credentialHex,
      credentialLabel: body.credentialLabel ?? 'merchant-scoped-credential',
      declaredPermissions: body.allowedScopes,
    });
    const encrypted = encryptAesGcm(body.credentialHex, encryptionKey);
    const wallet = await store.upsertWalletConfig(request.auth!.merchantId, {
      lightningNodePubkey: body.nodePubkey,
      lightningEndpoint: body.endpoint,
      lightningTlsCertFingerprint: body.tlsCertFingerprint ?? null,
      lightningSecretRef: encrypted,
      lightningImplementation: body.implementation,
    });
    return walletPublic(wallet);
  });

  // --- Public hosted checkout (no secrets) ---
  registerCheckoutRoutes(app, { paymentRouter, eventBus });

  // --- Payments ---
  app.post('/v1/payments', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const body = createPaymentRequestSchema.parse(request.body);
    const merchantId = request.auth!.merchantId;
    const scope = `merchant:${merchantId}:payments`;
    const lockKey = `${scope}:${request.idempotencyKey!}`;
    const outcome = await store.runExclusive(lockKey, async () => {
      const existing = await store.getIdempotency(scope, request.idempotencyKey!);
      if (existing) {
        if (existing.requestHash !== request.idempotencyRequestHash) {
          throw new SatoshiFlowError({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with a different request payload',
            statusCode: 409,
          });
        }
        return { statusCode: existing.statusCode, body: existing.responseJson };
      }
      const attribution = await resolveApiKeyAttribution(
        store,
        request.auth!,
        body.apiKeyId,
      );
      const payment = await paymentRouter.createPayment(
        merchantId,
        body,
        request.idempotencyKey!,
        attribution,
      );
      await store.putIdempotency({
        scope,
        key: request.idempotencyKey!,
        requestHash: request.idempotencyRequestHash!,
        responseJson: payment,
        statusCode: 201,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      return { statusCode: 201, body: payment };
    });
    return reply.status(outcome.statusCode).send(outcome.body);
  });

  app.get('/v1/payments/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return payments.get(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.get('/v1/payments', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = listPaymentsQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    return payments.list(request.auth!.merchantId, {
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: query.limit,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(apiKeyId !== undefined ? { apiKeyId } : {}),
    });
  });

  app.post('/v1/payments/:id/cancel', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return payments.cancel(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.get('/v1/payments/:id/bitcoin/pay-to-many', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    // Enforce business-key isolation before exposing rail details.
    await payments.get(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
    const result = await bitcoinRail.getPayToMany(request.auth!.merchantId, id);
    return {
      payment_id: result.payment_id,
      plan_kind: result.plan.kind,
      merchant_address: result.plan.merchantAddress,
      merchant_sats: result.plan.merchantAmountSats.toString(),
      fee_address: result.plan.feeAddress,
      fee_sats: result.plan.feeAmountSats.toString(),
      bip21_splits_outputs: false,
      uses_bip70: false,
      electrum_pay_to_many: result.export.electrumPayToMany,
      sparrow_csv: result.export.sparrowCsv,
      bitcoin_core_outputs: result.export.bitcoinCoreOutputs,
      instructions: result.export.instructions,
    };
  });

  // Public for hosted checkout (payment id is the checkout token). Authenticated
  // merchants may also call with payments:write for dashboard tooling.
  app.post('/v1/payments/:id/bitcoin/verify-psbt', async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        psbt: z.string().min(1),
        rawTxHex: z.string().min(1).optional(),
      })
      .parse(request.body);

    if (request.auth) {
      auth.assertScope(request.auth, 'payments:write');
      const result = await bitcoinRail.verifyAndBroadcastPsbt(
        request.auth.merchantId,
        id,
        body.psbt,
        body.rawTxHex,
      );
      return {
        payment_id: result.payment_id,
        ok: result.ok,
        status: result.status,
        message: result.message,
        txid: result.txid ?? null,
        merchant_vout: result.merchantVout,
        fee_vout: result.feeVout,
        merchant_sats: result.merchantSats.toString(),
        fee_sats: result.feeSats.toString(),
      };
    }

    const result = await bitcoinRail.verifyAndBroadcastPsbtByPaymentId(
      id,
      body.psbt,
      body.rawTxHex,
    );
    return {
      payment_id: result.payment_id,
      ok: result.ok,
      status: result.status,
      message: result.message,
      txid: result.txid ?? null,
      merchant_vout: result.merchantVout,
      fee_vout: result.feeVout,
      merchant_sats: result.merchantSats.toString(),
      fee_sats: result.feeSats.toString(),
    };
  });

  app.get('/v1/payments/:id/lightning', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    await payments.get(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
    return lightningRail.getLightningDetails(request.auth!.merchantId, id);
  });

  app.get('/v1/fee-obligations', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = listFeeObligationsQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const obligations = await store.listFeeObligations(request.auth!.merchantId, {
      ...(apiKeyId !== undefined ? { apiKeyId } : {}),
    });
    return {
      data: obligations.map((o) => ({
        id: o.id,
        payment_intent_id: o.paymentIntentId,
        amount_sats: o.amountSats.toString(),
        status: o.status,
        reason: o.reason,
        due_at: o.dueAt?.toISOString() ?? null,
        paid_at: o.paidAt?.toISOString() ?? null,
        created_at: o.createdAt.toISOString(),
        api_key_id: o.apiKeyId,
      })),
    };
  });

  app.post('/v1/fee-obligations/:id/settle-invoice', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = settleFeeObligationRequestSchema.parse(request.body ?? {});
    const result = await lightningRail.settleFeeObligationInvoice(
      request.auth!.merchantId,
      id,
      {
        ...(body.memo !== undefined ? { memo: body.memo } : {}),
        ...(body.expirySeconds !== undefined ? { expirySeconds: body.expirySeconds } : {}),
      },
    );
    return reply.status(201).send({
      fee_obligation_id: result.obligation.id,
      amount_sats: result.obligation.amountSats.toString(),
      payment_request: result.paymentRequest,
      payment_hash: result.paymentHash,
      fee_node_pubkey: result.feeNodePubkey,
      status: result.obligation.status,
    });
  });

  app.post('/v1/fee-obligations/:id/refresh-settlement', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const obligation = await lightningRail.refreshFeeObligationSettlement(
      request.auth!.merchantId,
      id,
    );
    return {
      fee_obligation_id: obligation.id,
      amount_sats: obligation.amountSats.toString(),
      status: obligation.status,
      paid_at: obligation.paidAt?.toISOString() ?? null,
      payment_hash: obligation.settlementPaymentHash,
    };
  });

  // --- Micro-credits (L402 prepaid metering) ---
  app.post('/v1/microcredits/accounts', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const body = createMicroCreditAccountRequestSchema.parse(request.body);
    const attribution = await resolveApiKeyAttribution(
      store,
      request.auth!,
      body.apiKeyId,
    );
    const account = await microcredits.createOrGetAccount(
      request.auth!.merchantId,
      body,
      attribution,
    );
    return reply.status(201).send(account);
  });

  app.get('/v1/microcredits/accounts', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = apiKeyIdQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const data = await microcredits.listAccounts(
      request.auth!.merchantId,
      apiKeyId ? { apiKeyId } : undefined,
    );
    return { data };
  });

  app.get('/v1/microcredits/accounts/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return microcredits.getAccount(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/microcredits/accounts/:id/topup', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const { id } = request.params as { id: string };
    const body = createMicroCreditTopupRequestSchema.parse(request.body);
    const attribution = await resolveApiKeyAttribution(store, request.auth!);
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    const result = await microcredits.createTopup(
      request.auth!.merchantId,
      id,
      body,
      request.idempotencyKey!,
      attribution,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
    return reply.status(201).send(result);
  });

  app.post('/v1/microcredits/accounts/:id/debit', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const { id } = request.params as { id: string };
    const body = debitMicroCreditRequestSchema.parse(request.body);
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    const result = await microcredits.debit(
      request.auth!.merchantId,
      id,
      body,
      request.idempotencyKey!,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
    return reply.status(result.replay ? 200 : 201).send(result);
  });

  // Explicitly reject simulation confirm outside lab
  app.post('/v1/payments/:id/confirm', async () => {
    throw new SimulationDisabledError();
  });

  // --- Phase 11: Billing plans ---
  app.post('/v1/plans', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const body = createBillingPlanSchema.parse(request.body);
    const plan = await plans.create(request.auth!.merchantId, body);
    return reply.status(201).send(plan);
  });

  app.get('/v1/plans', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = request.query as { active?: string };
    const activeOnly = query.active === 'true' || query.active === '1';
    const data = await plans.list(request.auth!.merchantId, activeOnly);
    return { data };
  });

  app.get('/v1/plans/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    return plans.get(request.auth!.merchantId, id);
  });

  app.patch('/v1/plans/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const body = updateBillingPlanSchema.parse(request.body);
    return plans.update(request.auth!.merchantId, id, body);
  });

  app.delete('/v1/plans/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await plans.delete(request.auth!.merchantId, id);
    return reply.status(204).send();
  });

  // --- Phase 11: NWC Mandates ---
  app.post('/v1/mandates', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const body = createMandateSchema.parse(request.body);
    const mandate = await mandates.create(request.auth!.merchantId, body);
    return reply.status(201).send(mandate);
  });

  app.get('/v1/mandates', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const data = await mandates.list(request.auth!.merchantId);
    return { data };
  });

  app.get('/v1/mandates/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    return mandates.get(request.auth!.merchantId, id);
  });

  app.post('/v1/mandates/:id/revoke', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    return mandates.revoke(request.auth!.merchantId, id);
  });

  app.post('/v1/mandates/:id/pause', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    return mandates.pause(request.auth!.merchantId, id);
  });

  app.post('/v1/mandates/:id/resume', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    return mandates.resume(request.auth!.merchantId, id);
  });

  // --- Phase 11: Subscriptions ---
  app.post('/v1/subscriptions', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    const body = createSubscriptionSchema.parse(request.body);
    const attribution = await resolveApiKeyAttribution(
      store,
      request.auth!,
      body.apiKeyId,
    );
    const sub = await subscriptions.create(request.auth!.merchantId, body, attribution);
    return reply.status(201).send(sub);
  });

  app.get('/v1/subscriptions', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = listSubscriptionsQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const data = await subscriptions.list(
      request.auth!.merchantId,
      query.status,
      apiKeyId,
    );
    return { data };
  });

  app.get('/v1/subscriptions/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return subscriptions.get(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/subscriptions/:id/pause', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return subscriptions.pause(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/subscriptions/:id/resume', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return subscriptions.resume(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/subscriptions/:id/cancel', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return subscriptions.cancel(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/subscriptions/:id/renew', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const { id } = request.params as { id: string };
    const body = renewSubscriptionSchema.parse(request.body ?? {});
    const attribution = await resolveApiKeyAttribution(store, request.auth!);
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    const result = await subscriptions.renew(
      request.auth!.merchantId,
      id,
      body,
      request.idempotencyKey ?? `renew-${id}-${Date.now()}`,
      attribution,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
    return reply.status(body.preview ? 200 : 201).send(result);
  });

  // --- Phase 11: Installment / layaway plans ---
  app.post('/v1/installment-plans', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const body = createInstallmentPlanSchema.parse(request.body);
    const merchantId = request.auth!.merchantId;
    const scope = `merchant:${merchantId}:installment-plans`;
    const lockKey = `${scope}:${request.idempotencyKey!}`;
    const outcome = await store.runExclusive(lockKey, async () => {
      const existing = await store.getIdempotency(scope, request.idempotencyKey!);
      if (existing) {
        if (existing.requestHash !== request.idempotencyRequestHash) {
          throw new SatoshiFlowError({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with a different request payload',
            statusCode: 409,
          });
        }
        return { statusCode: existing.statusCode, body: existing.responseJson };
      }
      const attribution = await resolveApiKeyAttribution(
        store,
        request.auth!,
        body.apiKeyId,
      );
      const plan = await installments.create(
        merchantId,
        body,
        request.idempotencyKey!,
        attribution,
      );
      await store.putIdempotency({
        scope,
        key: request.idempotencyKey!,
        requestHash: request.idempotencyRequestHash!,
        responseJson: plan,
        statusCode: 201,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      return { statusCode: 201, body: plan };
    });
    return reply.status(outcome.statusCode).send(outcome.body);
  });

  app.get('/v1/installment-plans', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const query = listInstallmentPlansQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const data = await installments.list(
      request.auth!.merchantId,
      query.status,
      apiKeyId,
    );
    return { data };
  });

  app.get('/v1/installment-plans/:id', {
    preHandler: [app.authenticate, app.requireScope('payments:read')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return installments.get(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/installment-plans/:id/payments', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request, reply) => {
    if (await maybeReplayIdempotent(request, reply)) {
      return;
    }
    const { id } = request.params as { id: string };
    const body = createInstallmentPaymentSchema.parse(request.body);
    const merchantId = request.auth!.merchantId;
    const scope = `merchant:${merchantId}:installment-payments`;
    const lockKey = `${scope}:${request.idempotencyKey!}`;
    const outcome = await store.runExclusive(lockKey, async () => {
      const existing = await store.getIdempotency(scope, request.idempotencyKey!);
      if (existing) {
        if (existing.requestHash !== request.idempotencyRequestHash) {
          throw new SatoshiFlowError({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with a different request payload',
            statusCode: 409,
          });
        }
        return { statusCode: existing.statusCode, body: existing.responseJson };
      }
      const attribution = await resolveApiKeyAttribution(store, request.auth!);
      const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
      const result = await installments.createPartialPayment(
        merchantId,
        id,
        body,
        request.idempotencyKey!,
        attribution,
        viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
      );
      await store.putIdempotency({
        scope,
        key: request.idempotencyKey!,
        requestHash: request.idempotencyRequestHash!,
        responseJson: result,
        statusCode: 201,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      return { statusCode: 201, body: result };
    });
    return reply.status(outcome.statusCode).send(outcome.body);
  });

  app.post('/v1/installment-plans/:id/settle', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const body = recordInstallmentSettlementSchema.parse(request.body);
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return installments.recordSettlement(
      request.auth!.merchantId,
      id,
      body,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/installment-plans/:id/cancel', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return installments.cancel(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  app.post('/v1/installment-plans/:id/expire', {
    preHandler: [app.authenticate, app.requireScope('payments:write')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const viewerApiKeyId = resolveViewerApiKeyId(request.auth!);
    return installments.expirePlan(
      request.auth!.merchantId,
      id,
      viewerApiKeyId ? { apiKeyId: viewerApiKeyId } : undefined,
    );
  });

  // --- Ledger ---
  app.get('/v1/ledger/entries', {
    preHandler: [app.authenticate, app.requireScope('ledger:read')],
  }, async (request) => {
    const query = listLedgerEntriesQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const page = await store.listLedgerEntries(request.auth!.merchantId, {
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: query.limit,
      ...(apiKeyId !== undefined ? { apiKeyId } : {}),
    });
    return {
      data: page.items.map((entry) => ({
        id: entry.id,
        journal_code: entry.journalCode,
        payment_intent_id: entry.paymentIntentId,
        description: entry.description,
        api_key_id: entry.apiKeyId,
        created_at: entry.createdAt.toISOString(),
        lines: entry.lines.map((line) => ({
          account_code: line.accountCode,
          direction: line.direction,
          amount_sats: line.amountSats.toString(),
          memo: line.memo,
        })),
      })),
      next_cursor: page.nextCursor,
    };
  });

  // --- Webhooks ---
  app.post('/v1/webhooks', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request, reply) => {
    const body = createWebhookEndpointSchema.parse(request.body);
    const endpoint = await webhooks.createEndpoint(request.auth!.merchantId, body);
    return reply.status(201).send(webhookPublic(endpoint, true));
  });

  app.post('/v1/webhooks/endpoints', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request, reply) => {
    const body = createWebhookEndpointSchema.parse(request.body);
    const endpoint = await webhooks.createEndpoint(request.auth!.merchantId, body);
    return reply.status(201).send(webhookPublic(endpoint, true));
  });

  app.get('/v1/webhooks', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request) => {
    const endpoints = await webhooks.listEndpoints(request.auth!.merchantId);
    return { data: endpoints.map((e) => webhookPublic(e, false)) };
  });

  app.patch('/v1/webhooks/:id', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const body = updateWebhookEndpointSchema.parse(request.body);
    const updated = await webhooks.updateEndpoint(request.auth!.merchantId, id, {
      ...(body.url !== undefined ? { url: body.url } : {}),
      ...(body.eventTypes !== undefined ? { eventTypes: body.eventTypes } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    });
    return webhookPublic(updated, false);
  });

  app.delete('/v1/webhooks/:id', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await webhooks.deleteEndpoint(request.auth!.merchantId, id);
    return reply.status(204).send();
  });

  app.get('/v1/webhooks/deliveries', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request) => {
    const deliveries = await store.listWebhookDeliveries(request.auth!.merchantId);
    return {
      data: deliveries.map((d) => ({
        id: d.id,
        webhook_endpoint_id: d.webhookEndpointId,
        event_type: d.eventType,
        event_id: d.eventId,
        status: d.status,
        status_code: d.statusCode,
        attempts: d.attempts,
        next_attempt_at: d.nextAttemptAt?.toISOString() ?? null,
        last_error: d.lastError,
        created_at: d.createdAt.toISOString(),
      })),
    };
  });

  app.post('/v1/webhooks/deliveries/:id/replay', {
    preHandler: [app.authenticate, app.requireScope('webhooks:manage')],
  }, async (request) => {
    const { id } = request.params as { id: string };
    const delivery = await outboxWriter.replayDelivery(request.auth!.merchantId, id);
    return {
      id: delivery.id,
      status: delivery.status,
      event_type: delivery.eventType,
      attempts: delivery.attempts,
      next_attempt_at: delivery.nextAttemptAt?.toISOString() ?? null,
    };
  });

  // --- Reconciliation (OWNER | ADMIN | FINANCE) ---
  app.post('/v1/reconciliation/runs', {
    preHandler: [app.authenticate, app.requireScope('ledger:read')],
  }, async (request, reply) => {
    assertFinanceRole(request.auth?.role);
    const body = z
      .object({
        merchantId: z.string().min(1).optional(),
        paymentIds: z.array(z.string().min(1)).optional(),
      })
      .parse(request.body ?? {});
    const result = await reconciliation.run({
      merchantId: body.merchantId ?? request.auth!.merchantId,
      ...(body.paymentIds !== undefined ? { paymentIds: body.paymentIds } : {}),
    });
    return reply.status(201).send(reconciliationPublic(result.run, result.discrepancies));
  });

  app.get('/v1/reconciliation/runs', {
    preHandler: [app.authenticate, app.requireScope('ledger:read')],
  }, async (request) => {
    assertFinanceRole(request.auth?.role);
    const query = apiKeyIdQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    const runs = await store.listReconciliationRuns(request.auth!.merchantId);
    const filtered = apiKeyId
      ? runs.filter((run) => {
          const summary = run.summary as { apiKeyId?: string | null } | null;
          return summary?.apiKeyId === apiKeyId;
        })
      : runs;
    const data = await Promise.all(
      filtered.map(async (run) => {
        const discrepancies = await store.listReconciliationDiscrepancies(run.id);
        return reconciliationPublic(run, discrepancies);
      }),
    );
    return { data };
  });

  app.get('/v1/reconciliation/by-api-key', {
    preHandler: [app.authenticate, app.requireScope('ledger:read')],
  }, async (request) => {
    assertFinanceRole(request.auth?.role);
    const query = apiKeyIdQuerySchema.parse(request.query);
    const apiKeyId = resolveListApiKeyFilter(request.auth!, query.apiKeyId);
    return reconciliationByApiKey.summarize(
      request.auth!.merchantId,
      apiKeyId,
    );
  });

  app.get('/v1/reconciliation/runs/:id', {
    preHandler: [app.authenticate, app.requireScope('ledger:read')],
  }, async (request) => {
    assertFinanceRole(request.auth?.role);
    const { id } = request.params as { id: string };
    const run = await store.getReconciliationRun(id);
    if (!run) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Reconciliation run not found' });
    }
    if (run.merchantId && run.merchantId !== request.auth!.merchantId) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Reconciliation run not found' });
    }
    const discrepancies = await store.listReconciliationDiscrepancies(id);
    return reconciliationPublic(run, discrepancies);
  });

  app.addHook('onClose', async () => {
    await eventBus.close();
    if (liveProbes) {
      await liveProbes.close();
    }
  });

  const services: AppServices = {
    store,
    auth,
    apiKeys,
    payments,
    microcredits,
    plans,
    mandates,
    subscriptions,
    installments,
    paymentRouter,
    bitcoinRail,
    lightningRail,
    webhooks,
    outboxWriter,
    eventBus,
    reconciliation,
    reconciliationByApiKey,
    rates,
    config,
  };
  Object.defineProperty(app, 'services', { value: services, enumerable: true });
  return app as unknown as FastifyInstance & { services: AppServices };
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function assertFinanceRole(role: string | undefined): void {
  // JWT sessions must be OWNER | ADMIN | FINANCE. API keys omit role and rely on ledger:read scope.
  if (role === undefined) {
    return;
  }
  if (role !== 'OWNER' && role !== 'ADMIN' && role !== 'FINANCE') {
    throw new SatoshiFlowError({
      code: 'FORBIDDEN',
      message: 'Reconciliation requires OWNER, ADMIN, or FINANCE role',
    });
  }
}

function reconciliationPublic(
  run: Awaited<ReturnType<AppStore['getReconciliationRun']>> & object,
  discrepancies: Awaited<ReturnType<AppStore['listReconciliationDiscrepancies']>>,
) {
  if (!run) {
    throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Reconciliation run not found' });
  }
  return {
    id: run.id,
    merchant_id: run.merchantId,
    status: run.status,
    started_at: run.startedAt.toISOString(),
    finished_at: run.finishedAt?.toISOString() ?? null,
    summary: run.summary,
    discrepancies: discrepancies.map((d) => ({
      id: d.id,
      payment_intent_id: d.paymentIntentId,
      kind: d.kind,
      expected: d.expectedJson,
      observed: d.observedJson,
      status: d.status,
      notes: d.notes,
      created_at: d.createdAt.toISOString(),
    })),
  };
}

function resolveFeeNodeFromEnv(config: AppConfig): LightningNodeClient | null {
  const restUrl =
    config.env.LND_SATOSHIFLOW_REST_URL ??
    config.env.SATOSHIFLOW_LIGHTNING_FEE_NODE_URL ??
    config.env.LND_REST_URL;
  if (!restUrl) {
    return null;
  }

  let macaroonHex = config.env.LND_MACAROON_HEX;
  const macaroonPath =
    config.env.LND_SATOSHIFLOW_MACAROON_PATH ?? config.env.LND_MACAROON_PATH;
  if (!macaroonHex && macaroonPath) {
    try {
      macaroonHex = readFileSync(macaroonPath).toString('hex');
    } catch {
      return null;
    }
  }
  if (!macaroonHex) {
    return null;
  }

  const tlsCertPem = readOptionalTlsCertPem(config.env.LND_TLS_CERT_PATH);

  return buildLndNodeClient({
    endpoint: restUrl,
    macaroonHex,
    ...(tlsCertPem !== undefined ? { tlsCertPem } : {}),
    rejectUnauthorized: config.env.LND_TLS_REJECT_UNAUTHORIZED,
    label: 'satoshiflow-fee-invoice.macaroon',
  });
}

function walletPublic(wallet: Awaited<ReturnType<AppStore['upsertWalletConfig']>>) {
  return {
    id: wallet.id,
    merchantId: wallet.merchantId,
    onchainDescriptor: wallet.onchainDescriptor,
    onchainNetwork: wallet.onchainNetwork,
    preferredScriptType: wallet.preferredScriptType,
    derivationIndex: wallet.derivationIndex,
    lightningNodePubkey: wallet.lightningNodePubkey,
    lightningEndpoint: wallet.lightningEndpoint,
    lightningTlsCertFingerprint: wallet.lightningTlsCertFingerprint,
    lightningImplementation: wallet.lightningImplementation,
    hasLightningCredential: Boolean(wallet.lightningSecretRef),
    updatedAt: wallet.updatedAt.toISOString(),
  };
}

function webhookPublic(
  endpoint: Awaited<ReturnType<WebhookService['createEndpoint']>>,
  includeSecret: boolean,
) {
  return {
    id: endpoint.id,
    url: endpoint.url,
    eventTypes: endpoint.eventTypes,
    isActive: endpoint.isActive,
    ...(includeSecret ? { secret: endpoint.secret } : {}),
    createdAt: endpoint.createdAt.toISOString(),
    updatedAt: endpoint.updatedAt.toISOString(),
  };
}

