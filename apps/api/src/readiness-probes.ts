import { Redis } from 'ioredis';
import pg from 'pg';

const PROBE_TIMEOUT_MS = 2_000;

export interface LiveProbeHandles {
  pingPostgres: () => Promise<boolean>;
  pingRedis: () => Promise<boolean>;
  close: () => Promise<void>;
}

/**
 * Live Postgres + Redis probes for non-test runtimes.
 * Responses never include connection strings or credentials.
 */
export function createLiveProbes(options: {
  databaseUrl: string;
  redisUrl: string;
}): LiveProbeHandles {
  const pool = new pg.Pool({
    connectionString: options.databaseUrl,
    connectionTimeoutMillis: PROBE_TIMEOUT_MS,
    max: 1,
    idleTimeoutMillis: 5_000,
  });
  const redis = new Redis(options.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: PROBE_TIMEOUT_MS,
    enableOfflineQueue: false,
  });

  return {
    async pingPostgres() {
      try {
        await withTimeout(pool.query('SELECT 1'), PROBE_TIMEOUT_MS);
        return true;
      } catch {
        return false;
      }
    },
    async pingRedis() {
      try {
        if (redis.status === 'wait' || redis.status === 'end') {
          await withTimeout(redis.connect(), PROBE_TIMEOUT_MS);
        }
        const pong = await withTimeout(redis.ping(), PROBE_TIMEOUT_MS);
        return pong === 'PONG';
      } catch {
        return false;
      }
    },
    async close() {
      await Promise.allSettled([pool.end(), redis.quit()]);
    },
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('TimeoutError')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
