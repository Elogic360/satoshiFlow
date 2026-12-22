import { describe, expect, it } from 'vitest';
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { SATOSHI_STORE_APP, loadStoreConfig } from './index.js';

describe('@satoshiflow/satoshi-store', () => {
  it('exports the store app marker and loads config', () => {
    expect(SATOSHI_STORE_APP).toBe('@satoshiflow/satoshi-store');
    const config = loadStoreConfig({
      SATOSHIFLOW_API_KEY: 'sf_test_x',
      SATOSHIFLOW_WEBHOOK_SECRET: 'whsec_x',
    });
    expect(config.PORT).toBe(4010);
    expect(
      new SatoshiFlowClient({
        baseUrl: config.SATOSHIFLOW_API_URL,
        apiKey: config.SATOSHIFLOW_API_KEY,
        allowMismatchedKey: true,
      }),
    ).toBeTruthy();
  });
});
