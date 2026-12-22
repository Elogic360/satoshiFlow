import { describe, expect, it } from 'vitest';
import { createStoreClient, SATOSHI_STORE_APP } from './index.js';

describe('@satoshiflow/satoshi-store', () => {
  it('creates a public API client only', () => {
    expect(SATOSHI_STORE_APP).toBe('@satoshiflow/satoshi-store');
    expect(createStoreClient('http://localhost:3000', 'sf_test_x')).toBeTruthy();
  });
});
