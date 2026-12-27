import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { ApiKeyScope } from '@satoshiflow/validation';
import {
  apiKeyLookupPrefix,
  constantTimeEqual,
  generateApiKeySecret,
  hashApiKey,
} from '../lib/crypto.js';
import type { ApiKeyRecord, AppStore } from '../store/types.js';
import type { AuthContext } from './auth.js';

export class ApiKeyService {
  constructor(
    private readonly store: AppStore,
    private readonly pepper: string,
  ) {}

  async create(
    merchantId: string,
    input: {
      scopes: ApiKeyScope[];
      isLive: boolean;
      expiresAt?: string;
      label?: string | null;
      businessName?: string | null;
    },
  ): Promise<{ record: ApiKeyRecord; secret: string }> {
    const { secret, lookupPrefix } = generateApiKeySecret(input.isLive);
    const keyHash = hashApiKey(secret, this.pepper);
    const record = await this.store.createApiKey({
      merchantId,
      keyHash,
      prefix: lookupPrefix,
      label: input.label ?? null,
      businessName: input.businessName ?? null,
      scopes: input.scopes,
      isLive: input.isLive,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    });
    return { record, secret };
  }

  async list(merchantId: string): Promise<ApiKeyRecord[]> {
    return this.store.listApiKeys(merchantId);
  }

  async revoke(merchantId: string, apiKeyId: string): Promise<ApiKeyRecord> {
    const revoked = await this.store.revokeApiKey(merchantId, apiKeyId);
    if (!revoked) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'API key not found' });
    }
    return revoked;
  }

  async authenticate(bearerToken: string): Promise<AuthContext> {
    if (!bearerToken.startsWith('sf_test_') && !bearerToken.startsWith('sf_live_')) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Invalid API key format',
      });
    }
    const prefix = apiKeyLookupPrefix(bearerToken);
    const record = await this.store.findApiKeyByPrefix(prefix);
    if (!record || record.revokedAt) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'API key not found or revoked',
      });
    }
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'API key expired',
      });
    }
    const expected = hashApiKey(bearerToken, this.pepper);
    if (!constantTimeEqual(expected, record.keyHash)) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Invalid API key',
      });
    }
    await this.store.touchApiKey(record.id);
    return {
      merchantId: record.merchantId,
      kind: 'api_key',
      apiKeyId: record.id,
      scopes: record.scopes,
    };
  }
}

export function toPublicApiKey(record: ApiKeyRecord): Record<string, unknown> {
  return {
    id: record.id,
    prefix: record.prefix,
    label: record.label,
    businessName: record.businessName,
    scopes: record.scopes,
    isLive: record.isLive,
    revokedAt: record.revokedAt?.toISOString() ?? null,
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    expiresAt: record.expiresAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  };
}
