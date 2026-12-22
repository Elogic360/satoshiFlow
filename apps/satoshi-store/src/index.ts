import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

/**
 * Satoshi Store scaffold (Phase 9).
 * Boundary rule: public /v1 + sdk-js only — never packages/database or blockchain creds.
 */
export function createStoreClient(baseUrl: string, apiKey: string): SatoshiFlowClient {
  return new SatoshiFlowClient({ baseUrl, apiKey });
}

export const SATOSHI_STORE_APP = '@satoshiflow/satoshi-store' as const;
