import { createPrismaClient, type PrismaClient } from '@satoshiflow/database';
import { MemoryStore } from './memory-store.js';
import { PrismaStore } from './prisma-store.js';
import type { AppStore } from './types.js';

const PROBE_TIMEOUT_MS = 2_000;

export interface CreateAppStoreResult {
  store: AppStore;
  kind: 'prisma' | 'memory';
  disconnect?: () => Promise<void>;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('database probe timed out')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function probePrisma(prisma: PrismaClient): Promise<void> {
  await withTimeout(prisma.$queryRaw`SELECT 1`, PROBE_TIMEOUT_MS);
}

/**
 * Prefer Postgres via Prisma when DATABASE_URL is reachable.
 * Falls back to MemoryStore so unit tests and local boots stay usable.
 */
export async function createAppStore(env: {
  DATABASE_URL: string;
}): Promise<CreateAppStoreResult> {
  const databaseUrl = env.DATABASE_URL.trim();
  if (!databaseUrl) {
    return { store: new MemoryStore(), kind: 'memory' };
  }

  const prisma = createPrismaClient(databaseUrl);
  try {
    await probePrisma(prisma);
    const store = new PrismaStore(prisma);
    return {
      store,
      kind: 'prisma',
      disconnect: async () => {
        await prisma.$disconnect();
      },
    };
  } catch {
    await prisma.$disconnect().catch(() => undefined);
    return { store: new MemoryStore(), kind: 'memory' };
  }
}
