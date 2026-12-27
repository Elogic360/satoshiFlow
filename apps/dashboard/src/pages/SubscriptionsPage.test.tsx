/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { SubscriptionsPage } from './SubscriptionsPage.js';

describe('SubscriptionsPage', () => {
  it('renders plans, subscriptions, and mandate sections', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'listPlans').mockResolvedValue({
      data: [
        {
          id: 'plan_1',
          name: 'Pro Monthly',
          description: null,
          kind: 'RECURRING',
          interval: 'MONTHLY',
          amount_minor: '1999',
          currency: 'USD',
          default_fx_policy: 'FIAT_PEGGED_DYNAMIC',
          grace_period_days: 7,
          active: true,
          metadata: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });
    vi.spyOn(client, 'listSubscriptions').mockResolvedValue({
      data: [
        {
          id: 'sub_1',
          plan_id: 'plan_1',
          customer_ref: 'cust_1',
          mandate_id: null,
          status: 'PAST_DUE',
          current_period_start: new Date().toISOString(),
          current_period_end: new Date().toISOString(),
          next_billing_at: new Date().toISOString(),
          dunning_attempt_count: 2,
          grace_ends_at: new Date().toISOString(),
          cancelled_at: null,
          metadata: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });
    vi.spyOn(client, 'listMandates').mockResolvedValue({ data: [] });

    render(
      <MockAuthProvider client={client}>
        <SubscriptionsPage />
      </MockAuthProvider>,
    );

    expect((await screen.findAllByText('Pro Monthly')).length).toBeGreaterThan(0);
    expect(screen.getByText('cust_1')).toBeInTheDocument();
    expect(screen.getAllByText('PAST_DUE').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Trigger renewal' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'NWC mandates' })).toBeInTheDocument();
  });
});
