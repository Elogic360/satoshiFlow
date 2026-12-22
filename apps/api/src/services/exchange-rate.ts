import { SatoshiFlowError } from '@satoshiflow/contracts';

export interface ExchangeRateQuote {
  /** Fiat minor units (e.g. cents) per 1 BTC */
  minorUnitsPerBtc: bigint;
  currency: string;
  provider: string;
  fetchedAt: Date;
  expiresAt: Date;
}

export interface ExchangeRateProvider {
  readonly name: string;
  fetchRate(currency: string): Promise<{ minorUnitsPerBtc: bigint; fetchedAt: Date }>;
}

export interface RateCache {
  get(key: string): Promise<ExchangeRateQuote | null>;
  set(key: string, value: ExchangeRateQuote, ttlSeconds: number): Promise<void>;
}

export class MemoryRateCache implements RateCache {
  private readonly map = new Map<string, { value: ExchangeRateQuote; expiresAtMs: number }>();

  async get(key: string): Promise<ExchangeRateQuote | null> {
    const hit = this.map.get(key);
    if (!hit) {
      return null;
    }
    if (Date.now() > hit.expiresAtMs) {
      this.map.delete(key);
      return null;
    }
    return hit.value;
  }

  async set(key: string, value: ExchangeRateQuote, ttlSeconds: number): Promise<void> {
    this.map.set(key, { value, expiresAtMs: Date.now() + ttlSeconds * 1000 });
  }
}

/** Injectable mock for tests — never use as production fallback. */
export class MockExchangeRateProvider implements ExchangeRateProvider {
  readonly name = 'mock';

  constructor(private readonly minorUnitsPerBtc: bigint = 9_500_000_00n) {}

  async fetchRate(currency: string): Promise<{ minorUnitsPerBtc: bigint; fetchedAt: Date }> {
    void currency;
    return { minorUnitsPerBtc: this.minorUnitsPerBtc, fetchedAt: new Date() };
  }
}

/**
 * HTTP market fetcher. Production must configure BTC_USD_RATE_PROVIDER_URL.
 * NEVER falls back to a hardcoded $60,000 rate.
 */
export class HttpExchangeRateProvider implements ExchangeRateProvider {
  readonly name = 'http-market';

  constructor(
    private readonly url: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetchRate(currency: string): Promise<{ minorUnitsPerBtc: bigint; fetchedAt: Date }> {
    const response = await this.fetchImpl(this.url, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: `Exchange rate provider returned HTTP ${response.status}`,
      });
    }
    const body = (await response.json()) as Record<string, unknown>;
    const rate = extractUsdPerBtc(body, currency);
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: 'Exchange rate provider returned an unusable rate',
      });
    }
    // Convert major units to minor (cents) with integer rounding.
    const minorUnitsPerBtc = BigInt(Math.round(rate * 100));
    return { minorUnitsPerBtc, fetchedAt: new Date() };
  }
}

function extractUsdPerBtc(body: Record<string, unknown>, currency: string): number | null {
  const upper = currency.toUpperCase();
  if (typeof body['rate'] === 'number') {
    return body['rate'];
  }
  if (typeof body['price'] === 'number') {
    return body['price'];
  }
  const bpi = body['bpi'];
  if (bpi && typeof bpi === 'object') {
    const currencyBlock = (bpi as Record<string, unknown>)[upper];
    if (currencyBlock && typeof currencyBlock === 'object') {
      const rateFloat = (currencyBlock as Record<string, unknown>)['rate_float'];
      if (typeof rateFloat === 'number') {
        return rateFloat;
      }
    }
  }
  const bitcoin = body['bitcoin'];
  if (bitcoin && typeof bitcoin === 'object') {
    const nested = (bitcoin as Record<string, unknown>)[currency.toLowerCase()];
    if (typeof nested === 'number') {
      return nested;
    }
  }
  return null;
}

export class ExchangeRateService {
  constructor(
    private readonly provider: ExchangeRateProvider,
    private readonly cache: RateCache,
    private readonly staleTtlSeconds: number,
  ) {
    if (this.staleTtlSeconds <= 0) {
      throw new SatoshiFlowError({
        code: 'CONFIG_ERROR',
        message: 'Exchange rate staleness TTL must be positive',
      });
    }
  }

  async getQuote(currency: string): Promise<ExchangeRateQuote> {
    const cacheKey = `fx:${this.provider.name}:${currency.toUpperCase()}`;
    const cached = await this.cache.get(cacheKey);
    if (cached) {
      const ageMs = Date.now() - cached.fetchedAt.getTime();
      if (ageMs > this.staleTtlSeconds * 1000) {
        throw new SatoshiFlowError({
          code: 'QUOTE_EXPIRED',
          message: 'Cached exchange rate exceeds staleness TTL',
          details: { ageMs, staleTtlSeconds: this.staleTtlSeconds },
        });
      }
      return cached;
    }

    const fetched = await this.provider.fetchRate(currency);
    const quote: ExchangeRateQuote = {
      minorUnitsPerBtc: fetched.minorUnitsPerBtc,
      currency: currency.toUpperCase(),
      provider: this.provider.name,
      fetchedAt: fetched.fetchedAt,
      expiresAt: new Date(fetched.fetchedAt.getTime() + this.staleTtlSeconds * 1000),
    };
    await this.cache.set(cacheKey, quote, this.staleTtlSeconds);
    return quote;
  }
}

/** Convert fiat minor units → sats using integer math (floor). */
export function fiatMinorToSats(fiatMinor: bigint, minorUnitsPerBtc: bigint): bigint {
  if (minorUnitsPerBtc <= 0n) {
    throw new RangeError('minorUnitsPerBtc must be positive');
  }
  // sats = fiatMinor * 100_000_000 / minorUnitsPerBtc
  return (fiatMinor * 100_000_000n) / minorUnitsPerBtc;
}

export function parseFiatAmountToMinor(amount: string, currency: string): bigint {
  const decimals = currency.toUpperCase() === 'BTC' ? 8 : 2;
  const [whole, frac = ''] = amount.split('.');
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0');
}
