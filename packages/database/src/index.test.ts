import { describe, expect, it } from 'vitest';
import { assertPrismaSchemaPresent, DATABASE_PACKAGE } from './index.js';

describe('@satoshiflow/database', () => {
  it('exposes package identity and schema path', () => {
    expect(DATABASE_PACKAGE).toBe('@satoshiflow/database');
    expect(assertPrismaSchemaPresent()).toContain('schema.prisma');
  });
});
