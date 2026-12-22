import { ConfigError } from '@satoshiflow/contracts';
import {
  allowPaymentSimulation,
  envSchema,
  isProductionLike,
  isSandboxLike,
  type Env,
} from './schema.js';

export interface LoadEnvOptions {
  /** Defaults to process.env */
  source?: NodeJS.ProcessEnv;
  /** When true, skip requiring DATABASE_URL for pure unit tests */
  relaxForTests?: boolean;
}

export interface AppConfig {
  env: Env;
  isSandbox: boolean;
  isProduction: boolean;
  allowPaymentSimulation: boolean;
}

export function loadEnv(options: LoadEnvOptions = {}): Env {
  const source = options.source ?? process.env;
  const candidate = { ...source };

  if (options.relaxForTests && !candidate['DATABASE_URL']) {
    candidate['DATABASE_URL'] = 'postgresql://test:test@localhost:5432/satoshiflow_test';
  }

  const parsed = envSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = parsed.error.flatten();
    throw new ConfigError('Invalid environment configuration', {
      fieldErrors: details.fieldErrors,
      formErrors: details.formErrors,
    });
  }
  return parsed.data;
}

export function loadConfig(options: LoadEnvOptions = {}): AppConfig {
  const env = loadEnv(options);
  return {
    env,
    isSandbox: isSandboxLike(env),
    isProduction: isProductionLike(env),
    allowPaymentSimulation: allowPaymentSimulation(env),
  };
}
