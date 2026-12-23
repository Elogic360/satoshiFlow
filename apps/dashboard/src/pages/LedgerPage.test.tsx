/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { LedgerPage } from './LedgerPage.js';

describe('LedgerPage custody separation', () => {
  it('labels merchant vs platform fee journal rows', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'listLedgerEntries').mockResolvedValue({
      data: [
        {
          id: 'le_merchant',
          journal_code: 'MERCHANT_RECEIPT',
          payment_intent_id: 'pay_1',
          description: 'Customer payment',
          created_at: new Date().toISOString(),
          lines: [
            { account_code: 'MERCHANT_CLEARING', direction: 'CREDIT', amount_sats: '1000', memo: null },
          ],
        },
        {
          id: 'le_fee',
          journal_code: 'PLATFORM_FEE',
          payment_intent_id: 'pay_1',
          description: 'Fee revenue',
          created_at: new Date().toISOString(),
          lines: [
            { account_code: 'PLATFORM_FEE_REVENUE', direction: 'CREDIT', amount_sats: '50', memo: null },
          ],
        },
      ],
      next_cursor: null,
    });
    vi.spyOn(client, 'listFeeObligations').mockResolvedValue({ data: [] });

    render(
      <MockAuthProvider client={client}>
        <LedgerPage />
      </MockAuthProvider>,
    );

    expect(await screen.findByText('Merchant Direct Receipts')).toBeInTheDocument();
    expect(screen.getByText('Platform Fee Revenue')).toBeInTheDocument();
    expect(screen.queryByText(/simulate/i)).not.toBeInTheDocument();
  });
});