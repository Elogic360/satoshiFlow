/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { LayawayPage } from './LayawayPage.js';

describe('LayawayPage', () => {
  it('renders instalment progress and FX policy', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'listInstallmentPlans').mockResolvedValue({
      data: [
        {
          id: 'ilp_1',
          plan_id: null,
          customer_ref: 'layaway_cust',
          status: 'PARTIALLY_PAID',
          target_amount_minor: '10000',
          currency: 'USD',
          fx_policy: 'FIAT_PEGGED_DYNAMIC',
          target_msat: '5000000',
          paid_msat: '2500000',
          paid_minor: '2500',
          overpaid_msat: '0',
          fee_msat_accrued: '0',
          fee_bps: 50,
          progress_bps: 2500,
          expires_at: null,
          version: 1,
          metadata: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    render(
      <MockAuthProvider client={client}>
        <LayawayPage />
      </MockAuthProvider>,
    );

    expect(await screen.findByText('layaway_cust')).toBeInTheDocument();
    expect(screen.getAllByText('FIAT_PEGGED_DYNAMIC').length).toBeGreaterThan(0);
    expect(screen.getByText(/2500 \/ 10000 USD/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next payment' })).toBeInTheDocument();
  });
});
