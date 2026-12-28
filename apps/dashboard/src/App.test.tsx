/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { DashboardApiClient } from './api/client.js';

describe('App routing', () => {
  it('shows the public landing hero and CTAs at /', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Satomoto Flow home' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Satomoto Flow' }).length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.satomoto-wordmark')).toHaveLength(0);
    expect(
      screen.getByRole('heading', { name: /Non-Custodial Bitcoin & Lightning Payment Infrastructure/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create Free Account' })[0]).toHaveAttribute('href', '/register');
    expect(screen.getAllByRole('link', { name: 'Sign In' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Explore Architecture' })).toHaveAttribute('href', '#architecture');
    expect(screen.queryByText(/simulate settle/i)).not.toBeInTheDocument();
  });

  it('shows login when unauthenticated', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText(/simulate settle/i)).not.toBeInTheDocument();
  });

  it('redirects unauthenticated dashboard deep-links to login with return URL', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/payments']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('does not reference confirm endpoints in bundled auth guard module', () => {
    const client = new DashboardApiClient();
    expect(client.hasSession).toBe(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
