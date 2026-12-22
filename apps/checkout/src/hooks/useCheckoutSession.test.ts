/**
 * @vitest-environment jsdom
 */
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { CHECKOUT_REFETCH_EVENTS, useCheckoutSession } from './useCheckoutSession.js';

const baseCheckout: PublicCheckoutView = {
  id: 'pay_test',
  status: 'PAYMENT_READY',
  rail: 'AUTO',
  orchestration: 'BOTH',
  fee_mode: 'CUSTOMER_PAYS',
  lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
  plan_kind: 'DUAL_OUTPUT',
  fee_bps: 50,
  settlement_status: 'PAYMENT_READY',
  expires_at: null,
  return_url: null,
  amounts: {
    merchant_sats: '100000',
    fee_sats: '500',
    total_sats: '100500',
    fiat_amount_minor: null,
    fiat_currency: null,
    exchange_rate_minor_per_btc: null,
  },
  merchant_payment_status: 'PENDING',
  fee_payment_status: 'PENDING',
  selected_rail: null,
  bitcoin: null,
  lightning: null,
  fee_obligation_id: null,
  proofs: {
    bitcoin_txid: null,
    bitcoin_merchant_outpoint: null,
    bitcoin_fee_outpoint: null,
    lightning_merchant_r_hash: null,
    lightning_fee_r_hash: null,
  },
};

describe('useCheckoutSession', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refetches checkout when SSE reports PAYMENT_DETECTED', async () => {
    const updated: PublicCheckoutView = { ...baseCheckout, status: 'PAYMENT_DETECTED' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => baseCheckout,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => updated,
      });
    vi.stubGlobal('fetch', fetchMock);

    class FakeEventSource {
      static instances: FakeEventSource[] = [];
      url: string;
      listeners = new Map<string, (event: MessageEvent<string>) => void>();
      constructor(url: string) {
        this.url = url;
        FakeEventSource.instances.push(this);
      }
      addEventListener(type: string, handler: (event: MessageEvent<string>) => void): void {
        this.listeners.set(type, handler);
      }
      close(): void {
        // noop
      }
      emit(type: string, data: unknown): void {
        const handler = this.listeners.get(type);
        handler?.({ data: JSON.stringify(data) } as MessageEvent<string>);
      }
    }
    vi.stubGlobal('EventSource', FakeEventSource);

    const { result } = renderHook(() => useCheckoutSession('pay_test'));

    await waitFor(() => expect(result.current.checkout?.status).toBe('PAYMENT_READY'));

    const es = FakeEventSource.instances[0];
    es?.emit('PAYMENT_DETECTED', {
      event: 'PAYMENT_DETECTED',
      paymentId: 'pay_test',
      status: 'PAYMENT_DETECTED',
      at: new Date().toISOString(),
    });

    await waitFor(() => expect(result.current.checkout?.status).toBe('PAYMENT_DETECTED'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(CHECKOUT_REFETCH_EVENTS.has('PAYMENT_DETECTED')).toBe(true);
  });
});