/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { DashboardApiClient } from '../api/client.js';

function seedSession() {
  sessionStorage.setItem('sf_dashboard_access_token', 'tok_test');
  sessionStorage.setItem('sf_dashboard_refresh_token', 'ref_test');
  sessionStorage.setItem(
    'sf_dashboard_merchant',
    JSON.stringify({ id: 'mrc_test', name: 'Test Merchant', slug: 'test-merchant' }),
  );
  sessionStorage.setItem(
    'sf_dashboard_user',
    JSON.stringify({ id: 'usr_test', email: 'owner@test.example', role: 'OWNER' }),
  );
}

function stubClient() {
  vi.spyOn(DashboardApiClient.prototype, 'listPayments').mockResolvedValue({ data: [], next_cursor: null });
  vi.spyOn(DashboardApiClient.prototype, 'listFeeObligations').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listLedgerEntries').mockResolvedValue({ data: [], next_cursor: null });
  vi.spyOn(DashboardApiClient.prototype, 'listApiKeys').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'getReconciliationByApiKey').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listWebhooks').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listWebhookDeliveries').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'getOpenApiDocument').mockResolvedValue({
    info: { title: 'SatoshiFlow', version: '1' },
  });
  vi.spyOn(DashboardApiClient.prototype, 'listPlans').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listSubscriptions').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listMandates').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listInstallmentPlans').mockResolvedValue({ data: [] });
  vi.spyOn(DashboardApiClient.prototype, 'listMicroCreditAccounts').mockResolvedValue({ data: [] });
}

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('Dashboard routes', () => {
  it('renders overview at /dashboard', async () => {
    seedSession();
    stubClient();
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Dashboard Overview' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Subscriptions' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Layaway' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Micro-Credits' })).toBeInTheDocument();
  });

  it('renders subscriptions, layaway, and micro-credits tabs', async () => {
    seedSession();
    stubClient();
    const subscriptions = render(
      <MemoryRouter initialEntries={['/dashboard/subscriptions']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Subscriptions', level: 2 })).toBeInTheDocument();
    subscriptions.unmount();

    const layaway = render(
      <MemoryRouter initialEntries={['/dashboard/layaway']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Layaway' })).toBeInTheDocument();
    layaway.unmount();

    render(
      <MemoryRouter initialEntries={['/dashboard/microcredits']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Micro-Credits' })).toBeInTheDocument();
  });
});
