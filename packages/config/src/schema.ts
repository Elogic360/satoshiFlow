import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());

/**
 * Deployment modes with strict sandbox / production separation.
 * - lab / sandbox / regtest: local & CI development
 * - testnet: public test networks
 * - production / mainnet: commercial (simulation endpoints forbidden)
 */
export const deploymentEnvironmentSchema = z.enum([
  'lab',
  'sandbox',
  'regtest',
  'testnet',
  'mainnet',
  'production',
]);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SATOSHIFLOW_ENV: deploymentEnvironmentSchema.default('sandbox'),
    PORT: z.coerce.number().int().positive().default(3000),
    PUBLIC_API_BASE_URL: z.string().url().default('http://localhost:3000'),
    CHECKOUT_BASE_URL: z.string().url().default('http://localhost:5173'),
    DASHBOARD_BASE_URL: z.string().url().default('http://localhost:5174'),
    /**
     * Comma-separated allowed CORS origins.
     * Empty → reflect checkout + dashboard base URLs (lab/sandbox).
     * Production/mainnet must set an explicit allow-list (never `*`).
     */
    CORS_ALLOWED_ORIGINS: z.preprocess(emptyToUndefined, z.string().optional()),
    /** Bearer token required to scrape GET /metrics in production/mainnet. */
    METRICS_SCRAPE_TOKEN: optionalString,

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

    BITCOIN_RPC_URL: z.string().url().default('http://127.0.0.1:18443'),
    BITCOIN_RPC_USER: z.string().min(1).default('CHANGE_ME'),
    BITCOIN_RPC_PASSWORD: z.string().min(1).default('CHANGE_ME'),
    BITCOIN_NETWORK: z.enum(['regtest', 'testnet', 'signet', 'mainnet']).default('regtest'),
    BITCOIN_WATCH_WALLET_NAME: z.string().min(1).default('satoshiflow_watchonly'),
    BITCOIN_REQUIRED_CONFIRMATIONS: z.coerce.number().int().nonnegative().default(1),

    LND_REST_URL: optionalUrl,
    LND_GRPC_URL: optionalUrl,
    LND_MACAROON_PATH: optionalString,
    LND_MACAROON_HEX: optionalString,
    LND_TLS_CERT_PATH: optionalString,
    LND_TLS_REJECT_UNAUTHORIZED: z
      .preprocess(emptyToUndefined, z.enum(['true', 'false']).optional())
      .transform((v) => (v === undefined ? true : v === 'true')),

    LND_MERCHANT_REST_URL: optionalUrl,
    LND_MERCHANT_GRPC_URL: optionalUrl,
    LND_MERCHANT_MACAROON_PATH: optionalString,
    LND_SATOSHIFLOW_REST_URL: optionalUrl,
    LND_SATOSHIFLOW_GRPC_URL: optionalUrl,
    LND_SATOSHIFLOW_MACAROON_PATH: optionalString,

    SATOSHIFLOW_ONCHAIN_FEE_DESCRIPTOR: optionalString,
    SATOSHIFLOW_LIGHTNING_FEE_NODE_URL: optionalUrl,
    SATOSHIFLOW_FEE_BPS: z.coerce.number().int().nonnegative().default(50),
    SATOSHIFLOW_MIN_ONCHAIN_FEE_SATS: z.coerce.number().int().nonnegative().default(1000),

    BTC_USD_RATE_PROVIDER_URL: optionalUrl,
    BTC_USD_RATE_FALLBACK: z.preprocess(emptyToUndefined, z.coerce.number().positive().optional()),

    WEBHOOK_HMAC_SECRET: optionalString,
    SESSION_SECRET: optionalString,
    API_KEY_PEPPER: optionalString,
    JWT_ACCESS_SECRET: optionalString,
    JWT_REFRESH_SECRET: optionalString,
    /** 32-byte hex key for AES-256-GCM (Lightning credential encryption at rest). */
    DATA_ENCRYPTION_KEY: optionalString,
    /** Exchange-rate cache staleness TTL in seconds. */
    EXCHANGE_RATE_STALE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    WEBHOOK_REPLAY_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),

    OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrl,
    OTEL_SERVICE_NAME: z.string().default('satoshiflow-api'),

    ALLOW_PAYMENT_SIMULATION: z
      .preprocess(emptyToUndefined, z.enum(['true', 'false']).optional())
      .transform((v) => v === 'true'),
  })
  .superRefine((env, ctx) => {
    const isProductionLike = env.SATOSHIFLOW_ENV === 'production' || env.SATOSHIFLOW_ENV === 'mainnet';

    if (isProductionLike && env.ALLOW_PAYMENT_SIMULATION) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ALLOW_PAYMENT_SIMULATION'],
        message: 'ALLOW_PAYMENT_SIMULATION must be false in production/mainnet',
      });
    }

    if (isProductionLike && env.BITCOIN_NETWORK === 'regtest') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BITCOIN_NETWORK'],
        message: 'production/mainnet cannot use BITCOIN_NETWORK=regtest',
      });
    }

    if (isProductionLike && env.BITCOIN_RPC_PASSWORD === 'CHANGE_ME') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BITCOIN_RPC_PASSWORD'],
        message: 'Replace placeholder Bitcoin RPC credentials before production',
      });
    }

    if (isProductionLike && (!env.CORS_ALLOWED_ORIGINS || env.CORS_ALLOWED_ORIGINS.trim() === '*')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'CORS_ALLOWED_ORIGINS must be an explicit allow-list in production/mainnet (never *)',
      });
    }

    if (isProductionLike && env.CORS_ALLOWED_ORIGINS) {
      const origins = env.CORS_ALLOWED_ORIGINS.split(',')
        .map((o) => o.trim())
        .filter((o) => o.length > 0);
      const invalid = origins.filter((o) => {
        try {
          const url = new URL(o);
          return url.protocol !== 'http:' && url.protocol !== 'https:';
        } catch {
          return true;
        }
      });
      if (origins.length === 0 || invalid.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ALLOWED_ORIGINS'],
          message: 'CORS_ALLOWED_ORIGINS must contain at least one valid http(s) origin',
        });
      }
    }

    if (isProductionLike && !env.METRICS_SCRAPE_TOKEN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['METRICS_SCRAPE_TOKEN'],
        message: 'METRICS_SCRAPE_TOKEN is required in production/mainnet',
      });
    }

    if (isProductionLike && !env.SESSION_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET is required in production/mainnet',
      });
    }

    if (isProductionLike && !env.JWT_ACCESS_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET is required in production/mainnet',
      });
    }

    if (isProductionLike && !env.API_KEY_PEPPER) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['API_KEY_PEPPER'],
        message: 'API_KEY_PEPPER is required in production/mainnet',
      });
    }

    if (isProductionLike && !env.DATA_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATA_ENCRYPTION_KEY'],
        message: 'DATA_ENCRYPTION_KEY is required in production/mainnet',
      });
    }

    if (isProductionLike && !env.BTC_USD_RATE_PROVIDER_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BTC_USD_RATE_PROVIDER_URL'],
        message: 'Production must use a real FX rate provider URL (no hardcoded fallback)',
      });
    }

    if (isProductionLike && env.BTC_USD_RATE_FALLBACK !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BTC_USD_RATE_FALLBACK'],
        message: 'Hardcoded BTC_USD_RATE_FALLBACK is forbidden in production/mainnet',
      });
    }

    if (env.LND_MACAROON_HEX && env.SATOSHIFLOW_ENV !== 'lab' && env.SATOSHIFLOW_ENV !== 'sandbox') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['LND_MACAROON_HEX'],
        message: 'Prefer LND_MACAROON_PATH; hex macaroons are restricted to lab/sandbox',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function isSandboxLike(env: Pick<Env, 'SATOSHIFLOW_ENV'>): boolean {
  return (
    env.SATOSHIFLOW_ENV === 'lab' ||
    env.SATOSHIFLOW_ENV === 'sandbox' ||
    env.SATOSHIFLOW_ENV === 'regtest'
  );
}

export function isProductionLike(env: Pick<Env, 'SATOSHIFLOW_ENV'>): boolean {
  return env.SATOSHIFLOW_ENV === 'production' || env.SATOSHIFLOW_ENV === 'mainnet';
}

export function allowPaymentSimulation(env: Env): boolean {
  if (isProductionLike(env)) {
    return false;
  }
  return env.ALLOW_PAYMENT_SIMULATION || env.SATOSHIFLOW_ENV === 'lab';
}

/**
 * Resolve CORS allow-list. Never returns `*` for production-like envs.
 * Sandbox/lab defaults to checkout + dashboard URLs when unset.
 */
export function parseCorsAllowedOrigins(env: Env): string[] {
  const raw = env.CORS_ALLOWED_ORIGINS?.trim();
  if (raw && raw !== '*') {
    return raw
      .split(',')
      .map((o) => o.trim())
      .filter((o) => {
        if (!o) return false;
        try {
          const url = new URL(o);
          return url.protocol === 'http:' || url.protocol === 'https:';
        } catch {
          return false;
        }
      });
  }
  if (isProductionLike(env)) {
    return [];
  }
  return [env.CHECKOUT_BASE_URL, env.DASHBOARD_BASE_URL, env.PUBLIC_API_BASE_URL];
}
