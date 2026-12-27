/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LandingPage } from './LandingPage.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { DashboardApiClient } from '../api/client.js';

describe('LandingPage', () => {
  it('renders payment modes and switches the architecture CTA target', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    render(
      <MemoryRouter>
        <MockAuthProvider client={client} overrides={{ isAuthenticated: false, merchant: null, user: null }}>
          <LandingPage />
        </MockAuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /Five payment modes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /One-Time Checkout/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recurring Subscriptions/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pay Small Small Layaway/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /L402 Micro-Credits/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Future Multi-Rail/i })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /L402 Micro-Credits/i }));
    expect(screen.getByText(/Issue L402 challenges/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Python' }));
    expect(screen.getByText(/from satoshiflow import SatoshiFlowClient/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /TypeScript \/ JS/i }));
    expect(screen.getByText(/import \{ SatoshiFlowClient \}/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /One-Time Checkout/i }));
    expect(screen.getByText(/\$10\.00 → 10,000 sats/i)).toBeInTheDocument();
    expect(screen.getByText(/Non-custodial: merchant node receives directly/i)).toBeInTheDocument();
  });
});
