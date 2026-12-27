/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PaymentResponse } from '../api/types.js';
import { DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { PaymentsPage } from './PaymentsPage.js';

const samplePayment: PaymentResponse = {
  id: 'pay_test_1',
  status: 'PAYMENT_READY',
  rail: 'LIGHTNING',
  fee_mode: 'CUSTOMER_PAYS',
  lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
  fee_details: {
    fee_sats: '50',
    merchant_sats: '1000',
    total_sats: '1050',
    fee_bps: 50,
    fee_mode: 'CUSTOMER_PAYS',
    quote_id: null,
    quote_expires_at: null,
    plan_kind: 'DUAL_OUTPUT',
    fee_below_dust: false,
    dust_threshold_sats: null,
  },
  payment_methods: { onchain: null, lightning: null },
  checkout_url: null,
  expires_at: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('PaymentsPage', () => {
  it('renders independent badges and cancels via API', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'listApiKeys').mockResolvedValue({ data: [] });
    const listPayments = vi.spyOn(client, 'listPayments').mockResolvedValue({
      data: [samplePayment],
      next_cursor: null,
    });
    const cancelPayment = vi.spyOn(client, 'cancelPayment').mockResolvedValue({
      id: samplePayment.id,
      status: 'EXPIRED',
      previous_status: 'PAYMENT_READY',
    });

    render(
      <MockAuthProvider client={client}>
        <PaymentsPage />
      </MockAuthProvider>,
    );

    expect(await screen.findByText('pay_test_1')).toBeInTheDocument();
    expect(screen.getByText(/M:PAYMENT_READY/)).toBeInTheDocument();
    expect(screen.getByText(/F:PAYMENT_READY/)).toBeInTheDocument();
    expect(screen.getByText(/S:PAYMENT_READY/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(cancelPayment).toHaveBeenCalledWith('pay_test_1');
    expect(listPayments.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});