import { randomBytes } from 'node:crypto';

export function createPrefixedId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'id';
  return `${safePrefix}_${randomBytes(12).toString('hex')}`;
}
