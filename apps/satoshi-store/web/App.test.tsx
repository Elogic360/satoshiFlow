import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App.js';
import { CartProvider } from './cart.js';

vi.mock('./api.js', () => ({
  fetchBooks: vi.fn(async () => [
    {
      sku: 'btc-whitepaper',
      isbn: '978-0000000001',
      title: 'Bitcoin: A Peer-to-Peer Electronic Cash System',
      author: 'Satoshi Nakamoto',
      description: 'The original whitepaper.',
      category: 'bitcoin',
      coverHue: 36,
      priceUsd: '1.00',
      priceSats: 1000,
    },
  ]),
  fetchOrders: vi.fn(async () => []),
  fetchWebhookLog: vi.fn(async () => []),
}));

describe('Satoshi Store UI', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders brand and catalogue titles', async () => {
    render(
      <MemoryRouter>
        <CartProvider>
          <App />
        </CartProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Satoshi Store' })).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 2,
          name: 'Bitcoin: A Peer-to-Peer Electronic Cash System',
        }),
      ).toBeTruthy();
    });
  });
});
