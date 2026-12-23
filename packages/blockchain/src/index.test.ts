import { describe, expect, it } from 'vitest';
import { BitcoinProvider, LightningProvider } from './index.js';

describe('@satoshiflow/blockchain', () => {
  it('constructs providers without performing network I/O', () => {
    const btc = new BitcoinProvider({
      url: 'http://127.0.0.1:18443',
      user: 'bitcoin',
      pass: 'bitcoin',
    });
    const ln = new LightningProvider({
      url: 'https://127.0.0.1:8080',
      macaroonHex: '00',
      tlsRejectUnauthorized: false,
      timeoutMs: 1000,
    });
    expect(btc).toBeInstanceOf(BitcoinProvider);
    expect(ln).toBeInstanceOf(LightningProvider);
  });
});
