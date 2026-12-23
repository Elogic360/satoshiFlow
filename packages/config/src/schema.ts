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

    OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrl,
    OTEL_SERVICE_NAME: z.string().default('satoshiflow-api'),

    ALLOW_PAYMENT_SIMULATION: z
      .preprocess(emptyToUndefined, z.enum(['true', 'false']).optional())
      .transform((v) => v === 'true'),
    /** Prototype server.js lab routes (`/confirm`, `/webhooks/sign`). */
    SATOSHIFLOW_ENABLE_LAB_ENDPOINTS: z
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

    if (isProductionLike && env.SATOSHIFLOW_ENABLE_LAB_ENDPOINTS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SATOSHIFLOW_ENABLE_LAB_ENDPOINTS'],
        message: 'SATOSHIFLOW_ENABLE_LAB_ENDPOINTS must be false in production/mainnet',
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

    if (isProductionLike && !env.SESSION_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET is required in production/mainnet',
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
  return (
    env.ALLOW_PAYMENT_SIMULATION ||
    env.SATOSHIFLOW_ENABLE_LAB_ENDPOINTS ||
    env.SATOSHIFLOW_ENV === 'lab'
  );
}
