import { ConfigError } from '@satoshiflow/contracts';
import { describe, expect, it } from 'vitest';
import { loadConfig, loadEnv } from './load.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://satoshi:satoshi@localhost:5432/satoshiflow',
  BITCOIN_RPC_USER: 'bitcoin',
  BITCOIN_RPC_PASSWORD: 'bitcoin',
};

describe('@satoshiflow/config', () => {
  it('loads sandbox defaults without production secrets', () => {
    const config = loadConfig({
      source: {
        ...baseEnv,
        SATOSHIFLOW_ENV: 'sandbox',
        NODE_ENV: 'development',
      },
    });

    expect(config.isSandbox).toBe(true);
    expect(config.isProduction).toBe(false);
    expect(config.env.SATOSHIFLOW_FEE_BPS).toBe(50);
    expect(config.allowPaymentSimulation).toBe(false);
  });

  it('allows lab simulation flag', () => {
    const config = loadConfig({
      source: {
        ...baseEnv,
        SATOSHIFLOW_ENV: 'lab',
        ALLOW_PAYMENT_SIMULATION: 'true',
      },
    });
    expect(config.allowPaymentSimulation).toBe(true);
  });

  it('rejects simulation and regtest in production', () => {
    expect(() =>
      loadEnv({
        source: {
          ...baseEnv,
          SATOSHIFLOW_ENV: 'production',
          BITCOIN_NETWORK: 'regtest',
          ALLOW_PAYMENT_SIMULATION: 'true',
          CORS_ALLOWED_ORIGINS: 'https://checkout.example,https://dashboard.example',
          SESSION_SECRET: 'super-secret-session-value',
          JWT_ACCESS_SECRET: 'jwt-access',
          API_KEY_PEPPER: 'pepper',
          DATA_ENCRYPTION_KEY:
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          BTC_USD_RATE_PROVIDER_URL: 'https://rates.example/btc',
          BITCOIN_RPC_PASSWORD: 'real-password',
        },
      }),
    ).toThrow(ConfigError);
  });

  it('requires SESSION_SECRET in mainnet', () => {
    try {
      loadEnv({
        source: {
          ...baseEnv,
          SATOSHIFLOW_ENV: 'mainnet',
          BITCOIN_NETWORK: 'mainnet',
          BITCOIN_RPC_PASSWORD: 'real-password',
        },
      });
      expect.unreachable('expected ConfigError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const details = (err as ConfigError).details;
      expect(JSON.stringify(details)).toMatch(/SESSION_SECRET/);
    }
  });

  it('accepts a valid production configuration', () => {
    const env = loadEnv({
      source: {
        ...baseEnv,
        SATOSHIFLOW_ENV: 'production',
        NODE_ENV: 'production',
        BITCOIN_NETWORK: 'mainnet',
        BITCOIN_RPC_PASSWORD: 'real-password',
        CORS_ALLOWED_ORIGINS: 'https://checkout.example,https://dashboard.example',
        SESSION_SECRET: 'super-secret-session-value',
        JWT_ACCESS_SECRET: 'jwt-access-secret',
        JWT_REFRESH_SECRET: 'jwt-refresh-secret',
        API_KEY_PEPPER: 'api-key-pepper',
        DATA_ENCRYPTION_KEY:
          '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        BTC_USD_RATE_PROVIDER_URL: 'https://rates.example/btc-usd',
        LND_MACAROON_PATH: '/run/secrets/invoices.macaroon',
        METRICS_SCRAPE_TOKEN: 'metrics-scrape-token',
      },
    });
    expect(env.SATOSHIFLOW_ENV).toBe('production');
    expect(env.LND_TLS_REJECT_UNAUTHORIZED).toBe(true);
  });

  it('rejects a production CORS list with no valid origins', () => {
    expect(() =>
      loadEnv({
        source: {
          ...baseEnv,
          SATOSHIFLOW_ENV: 'production',
          NODE_ENV: 'production',
          BITCOIN_NETWORK: 'mainnet',
          BITCOIN_RPC_PASSWORD: 'real-password',
          CORS_ALLOWED_ORIGINS: ',',
          SESSION_SECRET: 'super-secret-session-value',
          JWT_ACCESS_SECRET: 'jwt-access-secret',
          JWT_REFRESH_SECRET: 'jwt-refresh-secret',
          API_KEY_PEPPER: 'api-key-pepper',
          DATA_ENCRYPTION_KEY:
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          BTC_USD_RATE_PROVIDER_URL: 'https://rates.example/btc-usd',
          METRICS_SCRAPE_TOKEN: 'metrics-scrape-token',
        },
      }),
    ).toThrow(ConfigError);
  });

  it('forbids hardcoded FX fallback in production', () => {
    expect(() =>
      loadEnv({
        source: {
          ...baseEnv,
          SATOSHIFLOW_ENV: 'production',
          NODE_ENV: 'production',
          BITCOIN_NETWORK: 'mainnet',
          BITCOIN_RPC_PASSWORD: 'real-password',
          CORS_ALLOWED_ORIGINS: 'https://checkout.example',
          SESSION_SECRET: 'super-secret-session-value',
          JWT_ACCESS_SECRET: 'jwt-access-secret',
          API_KEY_PEPPER: 'api-key-pepper',
          DATA_ENCRYPTION_KEY:
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          BTC_USD_RATE_PROVIDER_URL: 'https://rates.example/btc-usd',
          BTC_USD_RATE_FALLBACK: '60000',
        },
      }),
    ).toThrow(ConfigError);
  });
});

