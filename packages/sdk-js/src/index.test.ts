import { describe, expect, it } from 'vitest';
import { SatoshiFlowClient } from './index.js';

describe('@satoshiflow/sdk-js', () => {
  it('constructs a public API client', () => {
    const client = new SatoshiFlowClient({
      baseUrl: 'http://localhost:3000',
      apiKey: 'sf_test_example',
    });
    expect(client).toBeInstanceOf(SatoshiFlowClient);
  });
});
