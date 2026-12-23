import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { BitcoinRpcClient, BitcoinRpcError } from './rpc-client.js';

describe('BitcoinRpcClient', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts JSON-RPC with Basic auth and wallet path', async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ result: { chain: 'regtest', blocks: 101 }, error: null, id: 1 }),
    });

    const client = new BitcoinRpcClient({
      url: 'http://127.0.0.1:18443',
      user: 'satoshi',
      password: 'satoshi',
      wallet: 'watchonly',
    });

    const info = await client.getblockchaininfo();
    expect(info.chain).toBe('regtest');
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:18443/wallet/watchonly');
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: `Basic ${Buffer.from('satoshi:satoshi').toString('base64')}`,
    });
  });

  it('throws BitcoinRpcError on RPC error payload', async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        result: null,
        error: { code: -5, message: 'No such mempool transaction' },
        id: 1,
      }),
    });

    const client = new BitcoinRpcClient({
      url: 'http://127.0.0.1:18443',
      user: 'u',
      password: 'p',
    });

    await expect(client.getmempoolentry('ab'.repeat(32))).rejects.toBeInstanceOf(BitcoinRpcError);
  });

  it('withWallet clones credentials onto a new path', async () => {
    const client = new BitcoinRpcClient({
      url: 'http://127.0.0.1:18443',
      user: 'satoshi',
      password: 'satoshi',
    });
    const w = client.withWallet('customer');
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ result: [], error: null, id: 1 }),
    });
    await w.deriveaddresses('wpkh(tpub)/0/0');
    expect(fetchMock.mock.calls[0]![0]).toBe('http://127.0.0.1:18443/wallet/customer');
  });
});
