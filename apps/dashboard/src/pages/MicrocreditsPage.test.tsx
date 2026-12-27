/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { MicrocreditsPage } from './MicrocreditsPage.js';

describe('MicrocreditsPage', () => {
  it('lists L402 accounts with sats and msat balances', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'listMicroCreditAccounts').mockResolvedValue({
      data: [
        {
          id: 'mca_1',
          customer_ref: 'api_consumer',
          balance_msats: '2500000',
          balance_sats: '2500',
          remainder_msats: '0',
          total_credited_msats: '3000000',
          total_debited_msats: '500000',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    render(
      <MockAuthProvider client={client}>
        <MicrocreditsPage />
      </MockAuthProvider>,
    );

    expect(await screen.findByText('api_consumer')).toBeInTheDocument();
    expect(screen.getByText(/2500 sats · 2500000 msat/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create L402 account' })).toBeInTheDocument();
  });
});
