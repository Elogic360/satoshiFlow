import { describe, expect, it } from 'vitest';
import type { PaymentResponse } from '@satoshiflow/sdk-js';
import { buildStoreApp } from './app.js';
import { loadStoreConfig } from './config.js';
import { StoreRepository } from './repository.js';

function mockPayment(id: string): PaymentResponse {
  return {
    id,
    status: 'PAYMENT_READY',
    rail: 'AUTO',
    fee_mode: 'CUSTOMER_PAYS',
    lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
    fee_details: {
      fee_sats: '10',
      merchant_sats: '100',
      total_sats: '110',
      fee_bps: 50,
      fee_mode: 'CUSTOMER_PAYS',
      quote_id: null,
      quote_expires_at: null,
      plan_kind: 'MERCHANT_PAID_PERIODIC',
      fee_below_dust: false,
      dust_threshold_sats: null,
    },
    payment_methods: { onchain: null, lightning: null },
    checkout_url: `http://checkout.test/pay/${id}`,
    expires_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

describe('Satoshi Store Phase 11 showcases', () => {
  it('creates book club, layaway, and reader flows via SDK only', async () => {
    const installmentPlanId = 'ilp_test';
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('/v1/plans') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'plan_club',
            name: 'Club',
            description: null,
            kind: 'RECURRING',
            interval: 'MONTHLY',
            amount_minor: '999',
            currency: 'USD',
            default_fx_policy: 'FIAT_PEGGED_DYNAMIC',
            grace_period_days: 7,
            active: true,
            metadata: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/subscriptions') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sub_1',
            plan_id: 'plan_club',
            customer_ref: 'cust',
            mandate_id: null,
            status: 'ACTIVE',
            current_period_start: new Date().toISOString(),
            current_period_end: new Date().toISOString(),
            next_billing_at: new Date().toISOString(),
            dunning_attempt_count: 0,
            grace_ends_at: null,
            cancelled_at: null,
            metadata: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/installment-plans') && method === 'POST' && !url.includes('/payments')) {
        return new Response(
          JSON.stringify({
            id: installmentPlanId,
            plan_id: null,
            customer_ref: 'layaway',
            status: 'OPEN',
            target_amount_minor: '1000',
            currency: 'USD',
            fx_policy: 'FIAT_PEGGED_DYNAMIC',
            target_msat: '100000',
            paid_msat: '0',
            paid_minor: '0',
            overpaid_msat: '0',
            fee_msat_accrued: '0',
            fee_bps: 50,
            progress_bps: 0,
            expires_at: null,
            version: 0,
            metadata: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/installment-plans') && url.includes('/payments') && method === 'POST') {
        return new Response(
          JSON.stringify({
            plan: {
              id: installmentPlanId,
              status: 'PARTIALLY_PAID',
              progress_bps: 1000,
              paid_minor: '100',
              fx_policy: 'FIAT_PEGGED_DYNAMIC',
            },
            installment_payment: { id: 'ilpay_1', payment_intent_id: 'pay_partial' },
            payment: mockPayment('pay_partial'),
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/v1/payments') && method === 'POST') {
        return new Response(JSON.stringify(mockPayment('pay_partial')), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/v1/microcredits/accounts') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'mc_1',
            customer_ref: 'reader',
            balance_msats: '0',
            balance_sats: '0',
            remainder_msats: '0',
            total_credited_msats: '0',
            total_debited_msats: '0',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const app = await buildStoreApp({
      config: loadStoreConfig({
        SATOSHIFLOW_API_URL: 'http://satoshiflow.test',
        SATOSHIFLOW_API_KEY: 'sf_test_x',
        SATOSHIFLOW_WEBHOOK_SECRET: 'whsec_showcase',
        SATOSHIFLOW_CHECKOUT_BASE_URL: 'http://checkout.test',
        SATOSHI_STORE_PUBLIC_URL: 'http://store.test',
      }),
      repository: new StoreRepository(),
      fetchImpl,
      serveStatic: false,
    });

    const club = await app.inject({
      method: 'POST',
      url: '/api/book-club/subscribe',
      payload: { customerEmail: 'reader@example.com' },
    });
    expect(club.statusCode).toBe(200);
    expect(club.json().data.subscriptionId).toBe('sub_1');

    const layaway = await app.inject({
      method: 'POST',
      url: '/api/layaway',
      payload: { sku: 'layaway-small-book' },
    });
    expect(layaway.statusCode).toBe(200);
    const layawayId = layaway.json().data.id as string;

    const partial = await app.inject({
      method: 'POST',
      url: `/api/layaway/${layawayId}/pay`,
      payload: { amountUsd: 1 },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().data.checkoutUrl).toContain('pay_partial');

    const session = await app.inject({ method: 'POST', url: '/api/reader/session', payload: {} });
    expect(session.statusCode).toBe(200);
    expect(session.json().data.microCreditAccountId).toBe('mc_1');
  });
});