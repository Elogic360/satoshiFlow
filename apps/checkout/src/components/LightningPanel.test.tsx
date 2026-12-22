/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { LightningPanel } from './LightningPanel.js';
import { assertNoSimulateControls } from '../lib/noSimulate.js';

function checkout(partial: Partial<PublicCheckoutView>): PublicCheckoutView {
  return {
    id: 'pay_ln',
    status: 'PAYMENT_READY',
    rail: 'LIGHTNING',
    orchestration: 'LIGHTNING',
    fee_mode: 'CUSTOMER_PAYS',
    lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
    plan_kind: 'DUAL_OUTPUT',
    fee_bps: 50,
    settlement_status: 'PAYMENT_READY',
    expires_at: null,
    return_url: null,
    amounts: {
      merchant_sats: '1000',
      fee_sats: '10',
      total_sats: '1010',
      fiat_amount_minor: null,
      fiat_currency: null,
      exchange_rate_minor_per_btc: null,
    },
    merchant_payment_status: 'PENDING',
    fee_payment_status: 'PENDING',
    selected_rail: 'LIGHTNING',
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
    ...partial,
  };
}

describe('LightningPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders two steps for dual-invoice strategy', () => {
    render(
      <LightningPanel
        checkout={checkout({
          lightning: {
            status: 'INSTR_ISSUED',
            mode: 'CUSTOMER_DUAL_INVOICE',
            merchant_invoice: 'lnbc1merchant',
            fee_invoice: 'lnbc1fee',
            merchant_payment_hash: null,
            fee_payment_hash: null,
            merchant_amount_sats: '1000',
            fee_amount_sats: '10',
            merchant_node_pubkey: null,
            fee_node_pubkey: null,
            independent_invoices: 2,
            fake_single_payment_split: false,
            superseded: false,
          },
        })}
      />,
    );

    expect(screen.getByTestId('ln-step-1')).toBeInTheDocument();
    expect(screen.getByTestId('ln-step-2')).toBeInTheDocument();
    expect(screen.getByText(/independent BOLT11/i)).toBeInTheDocument();
    assertNoSimulateControls(document.body.textContent ?? '');
  });

  it('renders periodic one-tap copy for MERCHANT_PAID_PERIODIC', () => {
    render(
      <LightningPanel
        checkout={checkout({
          lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
          plan_kind: 'MERCHANT_PAID_PERIODIC',
          fee_mode: 'MERCHANT_PAYS',
          lightning: {
            status: 'INSTR_ISSUED',
            mode: 'MERCHANT_PAID_PERIODIC',
            merchant_invoice: 'lnbc1merchant',
            fee_invoice: null,
            merchant_payment_hash: null,
            fee_payment_hash: null,
            merchant_amount_sats: '1000',
            fee_amount_sats: '10',
            merchant_node_pubkey: null,
            fee_node_pubkey: null,
            independent_invoices: 1,
            fake_single_payment_split: false,
            superseded: false,
          },
        })}
      />,
    );

    expect(screen.getByTestId('lightning-periodic')).toBeInTheDocument();
    expect(screen.queryByTestId('ln-step-2')).not.toBeInTheDocument();
    expect(screen.getByText(/merchant obligation/i)).toBeInTheDocument();
  });

  it('keeps dual-invoice Lightning UX even when on-chain plan is merchant-paid', () => {
    render(
      <LightningPanel
        checkout={checkout({
          lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
          plan_kind: 'MERCHANT_PAID_PERIODIC',
          lightning: {
            status: 'INSTR_ISSUED',
            mode: 'CUSTOMER_DUAL_INVOICE',
            merchant_invoice: 'lnbc1merchant',
            fee_invoice: 'lnbc1fee',
            merchant_payment_hash: null,
            fee_payment_hash: null,
            merchant_amount_sats: '1000',
            fee_amount_sats: '10',
            merchant_node_pubkey: null,
            fee_node_pubkey: null,
            independent_invoices: 2,
            fake_single_payment_split: false,
            superseded: false,
          },
        })}
      />,
    );
    expect(screen.getByTestId('ln-step-2')).toBeInTheDocument();
  });
});