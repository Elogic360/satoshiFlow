/**
 * @vitest-environment jsdom
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { App, resolveCheckoutToken } from './App.js';
import { assertNoSimulateControls } from './lib/noSimulate.js';

const checkout: PublicCheckoutView = {
  id: 'pay_app',
  status: 'PAYMENT_READY',
  rail: 'AUTO',
  orchestration: 'BOTH',
  fee_mode: 'CUSTOMER_PAYS',
  lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
  plan_kind: 'DUAL_OUTPUT',
  fee_bps: 50,
  settlement_status: 'PAYMENT_READY',
  expires_at: new Date(Date.now() + 600_000).toISOString(),
  return_url: null,
  amounts: {
    merchant_sats: '50000',
    fee_sats: '250',
    total_sats: '50250',
    fiat_amount_minor: '10000',
    fiat_currency: 'USD',
    exchange_rate_minor_per_btc: '6000000',
  },
  merchant_payment_status: 'PENDING',
  fee_payment_status: 'PENDING',
  selected_rail: null,
  bitcoin: {
    status: 'INSTR_ISSUED',
    merchant_address: 'bcrt1qmerchant',
    fee_address: 'bcrt1qfee',
    uri: 'bitcoin:bcrt1qmerchant',
    uses_multi_output: true,
    expected_merchant_sats: '50000',
    expected_fee_sats: '250',
    pay_to_many: null,
    confirmations: 0,
    required_confirmations: 1,
    rbf: false,
    txid: null,
    merchant_vout: null,
    fee_vout: null,
    fee_below_dust: false,
    dust_threshold_sats: '546',
    plan_kind: 'DUAL_OUTPUT',
    superseded: false,
  },
  lightning: {
    status: 'INSTR_ISSUED',
    mode: 'CUSTOMER_DUAL_INVOICE',
    merchant_invoice: 'lnbc1merchant',
    fee_invoice: 'lnbc1fee',
    merchant_payment_hash: null,
    fee_payment_hash: null,
    merchant_amount_sats: '50000',
    fee_amount_sats: '250',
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
    lightning_merchant_r_hash: null,
    lightning_fee_r_hash: null,
  },
};

function collectSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    if (
      entry.endsWith('.test.ts') ||
      entry.endsWith('.test.tsx') ||
      entry === 'noSimulate.ts'
    ) {
      continue;
    }
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('App', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('resolves token from ?token= query', () => {
    window.history.replaceState({}, '', '/?token=pay_query');
    expect(resolveCheckoutToken()).toBe('pay_query');
  });

  it('resolves token from /pay/:id checkout URLs', () => {
    window.history.replaceState({}, '', '/pay/pay_path');
    expect(resolveCheckoutToken()).toBe('pay_path');
  });

  it('merges live checkout into UI without simulate controls', async () => {
    window.history.replaceState({}, '', '/?token=pay_app');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => checkout,
      }),
    );

    class QuietEventSource {
      close(): void {
        // noop
      }
      addEventListener(): void {
        // noop
      }
    }
    vi.stubGlobal('EventSource', QuietEventSource);

    render(<App />);

    await waitFor(() => expect(screen.getByTestId('amount-breakdown')).toBeInTheDocument());
    expect(screen.getByTestId('lightning-panel')).toBeInTheDocument();
    assertNoSimulateControls(document.body.textContent ?? '');

    const srcRoot = join(import.meta.dirname);
    for (const file of collectSourceFiles(srcRoot)) {
      assertNoSimulateControls(readFileSync(file, 'utf8'));
    }
  });
});