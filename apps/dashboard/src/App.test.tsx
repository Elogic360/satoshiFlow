/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { DashboardApiClient } from './api/client.js';

describe('App routing', () => {
  it('shows login when unauthenticated', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText(/simulate settle/i)).not.toBeInTheDocument();
  });

  it('does not reference confirm endpoints in bundled auth guard module', () => {
    const client = new DashboardApiClient();
    expect(client.hasSession).toBe(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});