/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { BitcoinPanel } from './BitcoinPanel.js';
import { assertNoSimulateControls } from '../lib/noSimulate.js';

function btcCheckout(payToMany: Record<string, unknown> | null): PublicCheckoutView {
  return {
    id: 'pay_btc',
    status: 'PAYMENT_READY',
    rail: 'ONCHAIN',
    orchestration: 'ONCHAIN',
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
    selected_rail: 'ONCHAIN',
    lightning: null,
    fee_obligation_id: null,
    proofs: {
      bitcoin_txid: null,
      bitcoin_merchant_outpoint: null,
      bitcoin_fee_outpoint: null,
      lightning_merchant_r_hash: null,
      lightning_fee_r_hash: null,
    },
    bitcoin: {
      status: 'INSTR_ISSUED',
      merchant_address: 'bcrt1qmerchant',
      fee_address: 'bcrt1qfee',
      uri: 'bitcoin:bcrt1qmerchant',
      uses_multi_output: true,
      expected_merchant_sats: '100000',
      expected_fee_sats: '500',
      pay_to_many: payToMany,
      confirmations: 0,
      required_confirmations: 1,
      rbf: true,
      txid: null,
      merchant_vout: null,
      fee_vout: null,
      fee_below_dust: false,
      dust_threshold_sats: '546',
      plan_kind: 'DUAL_OUTPUT',
      superseded: false,
    },
  };
}

describe('BitcoinPanel', () => {
  it('shows pay-to-many exports and verifies PSBT via public API', async () => {
    const payToMany = {
      kind: 'DUAL_OUTPUT',
      payToMany: {
        electrumPayToMany: 'bcrt1qmerchant, 0.00100000\nbcrt1qfee, 0.00000500',
        sparrowCsv: 'bcrt1qmerchant,0.00100000',
        bitcoinCoreOutputs: { bcrt1qmerchant: '0.00100000' },
        instructions: ['Use multi-output wallet'],
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        payment_id: 'pay_btc',
        ok: true,
        status: 'CONFIRMING',
        message: 'Outputs verified',
        txid: 'abc',
        merchant_vout: 0,
        fee_vout: 1,
        merchant_sats: '100000',
        fee_sats: '500',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<BitcoinPanel checkout={btcCheckout(payToMany)} />);

    expect(screen.getByText(/Pay-to-Many exports/i)).toBeInTheDocument();
    assertNoSimulateControls(document.body.textContent ?? '');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('PSBT base64'), 'cHNidP8');
    await user.click(screen.getByRole('button', { name: /Verify PSBT/i }));

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/v1/payments/pay_btc/bitcoin/verify-psbt'),
      expect.objectContaining({ method: 'POST' }),
    );

    expect(await screen.findByTestId('psbt-result')).toHaveTextContent('Outputs verified');
  });

  it('shows fallback copy when multi-output disabled', () => {
    const view = btcCheckout(null);
    if (view.bitcoin) {
      view.bitcoin.uses_multi_output = false;
      view.plan_kind = 'MERCHANT_PAID_PERIODIC';
      view.bitcoin.plan_kind = 'MERCHANT_PAID_PERIODIC';
    }
    render(<BitcoinPanel checkout={view} />);
    expect(screen.getByTestId('bitcoin-fallback')).toBeInTheDocument();
  });
});