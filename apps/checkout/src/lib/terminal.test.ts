import { describe, expect, it } from 'vitest';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { resolveTerminalKind } from './terminal.js';

function view(partial: Partial<PublicCheckoutView>): PublicCheckoutView {
  return {
    id: 'pay_term',
    status: 'PAID',
    rail: 'LIGHTNING',
    orchestration: 'LIGHTNING',
    fee_mode: 'CUSTOMER_PAYS',
    lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
    plan_kind: 'DUAL_OUTPUT',
    fee_bps: 50,
    settlement_status: 'PAID',
    expires_at: null,
    return_url: 'https://merchant.example/return',
    amounts: {
      merchant_sats: '100000',
      fee_sats: '503',
      total_sats: '100503',
      fiat_amount_minor: null,
      fiat_currency: null,
      exchange_rate_minor_per_btc: null,
    },
    merchant_payment_status: 'SETTLED',
    fee_payment_status: 'PENDING',
    selected_rail: 'LIGHTNING',
    bitcoin: null,
    lightning: {
      status: 'SETTLED',
      mode: 'CUSTOMER_DUAL_INVOICE',
      merchant_invoice: 'lnbc1merchant',
      fee_invoice: 'lnbc1fee',
      merchant_payment_hash: 'aa',
      fee_payment_hash: 'bb',
      merchant_amount_sats: '100000',
      fee_amount_sats: '503',
      merchant_node_pubkey: null,
      fee_node_pubkey: null,
      independent_invoices: 2,
      fake_single_payment_split: false,
      superseded: false,
    },
    fee_obligation_id: null,
    proofs: {
      bitcoin_txid: null,
      bitcoin_merchant_outpoint: null,
      bitcoin_fee_outpoint: null,
      lightning_merchant_r_hash: 'aa',
      lightning_fee_r_hash: 'bb',
    },
    ...partial,
  };
}

describe('resolveTerminalKind', () => {
  it('treats dual-invoice merchant settlement with unpaid fee as FEE_PENDING', () => {
    expect(resolveTerminalKind(view({}))).toBe('FEE_PENDING');
  });

  it('keeps Lightning dual-invoice fee as customer-paid even if an obligation flag is present', () => {
    expect(
      resolveTerminalKind(
        view({
          status: 'PAYMENT_READY',
          settlement_status: 'PAYMENT_READY',
          merchant_payment_status: 'PENDING',
          fee_payment_status: 'FEE_OBLIGATION_RECORDED',
        }),
      ),
    ).toBeNull();
  });

  it('does not ask the customer to pay a merchant-recorded periodic fee', () => {
    expect(
      resolveTerminalKind(
        view({
          lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
          plan_kind: 'MERCHANT_PAID_PERIODIC',
          fee_payment_status: 'FEE_OBLIGATION_RECORDED',
          lightning: {
            status: 'SETTLED',
            mode: 'MERCHANT_PAID_PERIODIC',
            merchant_invoice: 'lnbc1merchant',
            fee_invoice: null,
            merchant_payment_hash: 'aa',
            fee_payment_hash: null,
            merchant_amount_sats: '100000',
            fee_amount_sats: '500',
            merchant_node_pubkey: null,
            fee_node_pubkey: null,
            independent_invoices: 1,
            fake_single_payment_split: false,
            superseded: false,
          },
        }),
      ),
    ).toBe('PAID');
  });
});
