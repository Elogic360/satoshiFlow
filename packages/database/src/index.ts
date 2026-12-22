/**
 * Database package scaffold.
 * Prisma schema under ./prisma remains the source of truth (Phase 1+ runtime wiring).
 * Legacy migrate.sql is preserved for the prototype API until the Fastify cutover.
 */

export const DATABASE_PACKAGE = '@satoshiflow/database' as const;

export function assertPrismaSchemaPresent(): string {
  return 'packages/database/prisma/schema.prisma';
}
