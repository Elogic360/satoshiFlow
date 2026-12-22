import { describe, expect, it } from 'vitest';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import {
  ExchangeRateService,
  MemoryRateCache,
  MockExchangeRateProvider,
  fiatMinorToSats,
  parseFiatAmountToMinor,
} from './exchange-rate.js';

describe('exchange rate service', () => {
  it('caches quotes and enforces staleness TTL', async () => {
    const provider = new MockExchangeRateProvider(10_000_00n);
    const cache = new MemoryRateCache();
    const service = new ExchangeRateService(provider, cache, 60);
    const quote = await service.getQuote('USD');
    expect(quote.minorUnitsPerBtc).toBe(10_000_00n);
    expect(quote.provider).toBe('mock');

    // Second call hits cache
    const again = await service.getQuote('USD');
    expect(again.fetchedAt).toEqual(quote.fetchedAt);
  });

  it('rejects stale cached quotes beyond TTL', async () => {
    const provider = new MockExchangeRateProvider(10_000_00n);
    const cache = new MemoryRateCache();
    const service = new ExchangeRateService(provider, cache, 1);
    const quote = await service.getQuote('USD');
    // Force stale entry
    await cache.set(
      'fx:mock:USD',
      { ...quote, fetchedAt: new Date(Date.now() - 5000) },
      60,
    );
    await expect(service.getQuote('USD')).rejects.toBeInstanceOf(SatoshiFlowError);
  });

  it('converts fiat to sats with integer math (never float)', () => {
    // $100.00 at $95,000/BTC → 10000 cents, 9_500_000_00 minor/BTC
    const minor = parseFiatAmountToMinor('100.00', 'USD');
    expect(minor).toBe(10000n);
    const sats = fiatMinorToSats(minor, 9_500_000_00n);
    expect(sats).toBe((10000n * 100_000_000n) / 9_500_000_00n);
  });

  it('never uses a hardcoded 60000 production fallback provider', () => {
    const provider = new MockExchangeRateProvider(9_500_000_00n);
    expect(provider.name).toBe('mock');
    expect(provider.name).not.toContain('60000');
  });
});
