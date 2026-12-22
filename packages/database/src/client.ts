import { PrismaClient } from '@prisma/client';

/**
 * Shared Prisma client factory. Callers own lifecycle (connect/disconnect).
 * Prototype apps/api/server.js continues to use raw `pg` + migrate.sql until Phase 3 cutover.
 */
export function createPrismaClient(databaseUrl?: string): PrismaClient {
  if (databaseUrl !== undefined) {
    return new PrismaClient({
      datasources: {
        db: { url: databaseUrl },
      },
    });
  }
  return new PrismaClient();
}

export type { PrismaClient };
