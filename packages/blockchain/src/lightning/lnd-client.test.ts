import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import { LndClient, base64ToHex } from './lnd-client.js';

vi.mock('axios', () => {
  const create = vi.fn();
  return {
    default: { create },
    create,
  };
});

describe('LndClient', () => {
  const request = vi.fn();

  beforeEach(() => {
    request.mockReset();
    (axios.create as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ request });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  function client(): LndClient {
    return new LndClient({
      implementation: 'LND',
      endpoint: 'https://127.0.0.1:8080',
      credential: 'ab'.repeat(32),
      credentialLabel: 'invoices.macaroon',
      declaredPermissions: [
        'invoices:read',
        'invoices:write',
        'info:read',
        'offchain:read',
      ],
      rejectUnauthorized: true,
    });
  }

  it('sets Grpc-Metadata-macaroon and constructs an https agent', () => {
    client();
    expect(axios.create).toHaveBeenCalledOnce();
    const cfg = (axios.create as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      httpsAgent: unknown;
      headers: Record<string, string>;
    };
    expect(cfg.headers['Grpc-Metadata-macaroon']).toBe('ab'.repeat(32));
    expect(cfg.httpsAgent).toBeTruthy();
  });

  it('getInfo / addInvoice / lookupInvoice / decodePayReq / listInvoices', async () => {
    const rHashB64 = Buffer.from('11'.repeat(32), 'hex').toString('base64');
    request
      .mockResolvedValueOnce({
        status: 200,
        data: {
          identity_pubkey: '02' + 'aa'.repeat(32),
          alias: 'merchant',
          synced_to_chain: true,
          block_height: 120,
          version: '0.19.3-beta',
          chains: [{ chain: 'bitcoin', network: 'regtest' }],
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          r_hash: rHashB64,
          payment_request: 'lnbcrt1merchant',
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          r_hash: rHashB64,
          payment_request: 'lnbcrt1merchant',
          value: '100000',
          state: 'SETTLED',
          settled: true,
          amt_paid_sat: '100000',
          memo: 'sale',
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          destination: '02' + 'aa'.repeat(32),
          payment_hash: '11'.repeat(32),
          num_satoshis: '100000',
          description: 'sale',
          expiry: '3600',
          timestamp: '1',
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          invoices: [
            {
              r_hash: rHashB64,
              payment_request: 'lnbcrt1merchant',
              value: '100000',
              state: 'OPEN',
            },
          ],
        },
      });

    const c = client();
    const info = await c.getInfo();
    expect(info.pubkey).toMatch(/^02/);
    expect(info.network).toBe('regtest');

    const added = await c.addInvoice({ amountSats: 100_000n, memo: 'sale' });
    expect(added.paymentHash).toBe('11'.repeat(32));
    expect(added.paymentRequest).toBe('lnbcrt1merchant');

    const looked = await c.lookupInvoice('11'.repeat(32));
    expect(looked.state).toBe('SETTLED');
    expect(looked.amountPaidSats).toBe(100_000n);

    const decoded = await c.decodePayReq('lnbcrt1merchant');
    expect(decoded.destinationPubkey).toMatch(/^02/);

    const listed = await c.listInvoices();
    expect(listed).toHaveLength(1);
  });

  it('base64ToHex accepts hex passthrough', () => {
    expect(base64ToHex('ab'.repeat(32))).toBe('ab'.repeat(32));
  });
});
