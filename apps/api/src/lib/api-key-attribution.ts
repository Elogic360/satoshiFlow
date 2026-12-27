import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { AuthContext } from '../services/auth.js';
import type { ApiKeyAttributionFields, AppStore } from '../store/types.js';

export const UNATTRIBUTED_API_KEY: ApiKeyAttributionFields = {
  apiKeyId: null,
  apiKeyLabel: null,
  apiKeyBusinessName: null,
};

/**
 * Stamp resources with the authenticating API key, or with an explicit owned
 * apiKeyId when the caller is a dashboard JWT.
 */
export async function resolveApiKeyAttribution(
  store: AppStore,
  auth: AuthContext,
  explicitApiKeyId?: string | null,
): Promise<ApiKeyAttributionFields> {
  if (auth.kind === 'api_key') {
    const apiKeyId = auth.apiKeyId ?? null;
    if (!apiKeyId) {
      return UNATTRIBUTED_API_KEY;
    }
    const key = await store.findApiKeyById(auth.merchantId, apiKeyId);
    return {
      apiKeyId,
      apiKeyLabel: key?.label ?? null,
      apiKeyBusinessName: key?.businessName ?? null,
    };
  }

  if (!explicitApiKeyId) {
    return UNATTRIBUTED_API_KEY;
  }

  const key = await store.findApiKeyById(auth.merchantId, explicitApiKeyId);
  if (!key) {
    throw new SatoshiFlowError({
      code: 'NOT_FOUND',
      message: 'API key not found',
    });
  }
  return {
    apiKeyId: key.id,
    apiKeyLabel: key.label,
    apiKeyBusinessName: key.businessName,
  };
}

export function attributionFromRecord(record: {
  apiKeyId?: string | null;
  apiKeyLabel?: string | null;
  apiKeyBusinessName?: string | null;
}): ApiKeyAttributionFields {
  return {
    apiKeyId: record.apiKeyId ?? null,
    apiKeyLabel: record.apiKeyLabel ?? null,
    apiKeyBusinessName: record.apiKeyBusinessName ?? null,
  };
}
