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
    vi.spyOn(client, 'listApiKeys').mockResolvedValue({ data: [] });
    vi.spyOn(client, 'getReconciliationByApiKey').mockResolvedValue({
      data: [
        {
          api_key_id: 'key_1',
          business_name: 'Business 1',
          label: 'Storefront',
          prefix: 'sf_test_ab12',
          payment_count: 1,
          settled_merchant_msat: '100000000',
          fee_obligation_msat: '500000',
          settled_fee_msat: '500000',
          discrepancy_msat: '0',
          status: 'CLEAN',
        },
        {
          api_key_id: null,
          business_name: 'All Businesses',
          label: 'All Businesses',
          prefix: null,
          payment_count: 1,
          settled_merchant_msat: '100000000',
          fee_obligation_msat: '500000',
          settled_fee_msat: '500000',
          discrepancy_msat: '0',
          status: 'CLEAN',
        },
      ],
    });

    render(
      <MockAuthProvider client={client}>
        <LedgerPage />
      </MockAuthProvider>,
    );

    expect(await screen.findByText('Merchant Direct Receipts')).toBeInTheDocument();
    expect(screen.getByText('Platform Fee Revenue')).toBeInTheDocument();
    expect(await screen.findByText('Business 1')).toBeInTheDocument();
    expect(screen.getAllByText('All Businesses').length).toBeGreaterThan(0);
    expect(screen.getByText('Per-Business Reconciliation Breakdown')).toBeInTheDocument();
    expect(screen.queryByText(/simulate/i)).not.toBeInTheDocument();
  });
});