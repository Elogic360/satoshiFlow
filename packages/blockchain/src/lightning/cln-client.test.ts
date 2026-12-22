import { describe, expect, it, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { ClnClient } from './cln-client.js';

vi.mock('axios', () => {
  const create = vi.fn();
  return { default: { create }, create };
});

describe('ClnClient', () => {
  const post = vi.fn();

  beforeEach(() => {
    post.mockReset();
    (axios.create as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ post });
  });

  function client(): ClnClient {
    return new ClnClient({
      implementation: 'CLN',
      endpoint: 'https://127.0.0.1:3010',
      credential: 'test-rune-token',
      declaredPermissions: ['getinfo', 'invoice', 'listinvoices', 'decode'],
      rejectUnauthorized: true,
    });
  }

  it('calls getinfo / invoice / listinvoices / decode via JSON-RPC with Rune header', async () => {
    post
      .mockResolvedValueOnce({
        status: 200,
        data: {
          result: {
            id: '03' + 'bb'.repeat(32),
            alias: 'cln-merchant',
            network: 'regtest',
            blockheight: 110,
            version: 'v25.09',
          },
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          result: {
            bolt11: 'lnbcrt1cln',
            payment_hash: '22'.repeat(32),
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          result: {
            invoices: [
              {
                payment_hash: '22'.repeat(32),
                bolt11: 'lnbcrt1cln',
                status: 'paid',
                amount_msat: '100000000msat',
                amount_received_msat: '100000000msat',
              },
            ],
          },
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          result: {
            payment_hash: '22'.repeat(32),
            payee: '03' + 'bb'.repeat(32),
            amount_msat: '100000000msat',
            description: 'sale',
            expiry: 3600,
          },
        },
      });

    const c = client();
    expect(axios.create).toHaveBeenCalled();
    const cfg = (axios.create as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      headers: Record<string, string>;
    };
    expect(cfg.headers.Rune).toBe('test-rune-token');

    const info = await c.getInfo();
    expect(info.pubkey).toMatch(/^03/);

    const invoice = await c.addInvoice({ amountSats: 100_000n, memo: 'sale' });
    expect(invoice.paymentHash).toBe('22'.repeat(32));

    const looked = await c.lookupInvoice('22'.repeat(32));
    expect(looked.state).toBe('SETTLED');
    expect(looked.amountPaidSats).toBe(100_000n);

    const decoded = await c.decodePayReq('lnbcrt1cln');
    expect(decoded.destinationPubkey).toMatch(/^03/);
  });

  it('refuses forbidden RPC methods at the adapter boundary', async () => {
    const c = client();
    // Access private rpc via casting for negative test of allowlist
    await expect(
      (
        c as unknown as { rpc: (m: string) => Promise<unknown> }
      ).rpc('pay'),
    ).rejects.toThrow(/not permitted/);
  });
});
