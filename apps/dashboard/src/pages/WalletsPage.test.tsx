/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, DashboardApiClient } from '../api/client.js';
import { MockAuthProvider } from '../test/mockAuth.js';
import { WalletsPage } from './WalletsPage.js';

describe('WalletsPage', () => {
  it('rejects admin.macaroon in the UX before submit', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    const putLightning = vi.spyOn(client, 'putLightningWallet');

    render(
      <MockAuthProvider client={client}>
        <WalletsPage />
      </MockAuthProvider>,
    );

    const user = userEvent.setup({ delay: null });
    await user.type(screen.getByLabelText(/node pubkey/i), '0'.repeat(66));
    await user.type(screen.getByLabelText(/endpoint/i), 'https://node.example');
    await user.type(screen.getByLabelText(/credential label/i), 'my admin.macaroon file');
    await user.type(screen.getByLabelText(/scoped macaroon/i), 'a'.repeat(32));
    await user.click(screen.getByRole('button', { name: /save lightning credentials/i }));

    expect(screen.getByText(/admin.macaroon is not allowed/i)).toBeInTheDocument();
    expect(putLightning).not.toHaveBeenCalled();
  });

  it('blocks xprv material in the watch-only form before submit', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    const putOnchain = vi.spyOn(client, 'putOnchainWallet');
    vi.spyOn(client, 'getWallets').mockRejectedValue(new ApiClientError(404, 'Wallet config not found'));

    render(
      <MockAuthProvider client={client}>
        <WalletsPage />
      </MockAuthProvider>,
    );

    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByLabelText(/output descriptor/i));
    await user.paste(
      'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi',
    );
    await user.click(screen.getByRole('button', { name: /save on-chain config/i }));

    expect(screen.getByText(/Private key material is not accepted/i)).toBeInTheDocument();
    expect(putOnchain).not.toHaveBeenCalled();
  });

  it('surfaces API private-key rejection message', async () => {
    const client = new DashboardApiClient('http://localhost:0');
    vi.spyOn(client, 'getWallets').mockRejectedValue(new ApiClientError(404, 'Wallet config not found'));
    vi.spyOn(client, 'putOnchainWallet').mockRejectedValue(
      new ApiClientError(400, 'Private key material rejected'),
    );

    render(
      <MockAuthProvider client={client}>
        <WalletsPage />
      </MockAuthProvider>,
    );

    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByLabelText(/output descriptor/i));
    await user.paste('xpub6CUGRUonZSF4kMWJVjPBrvNGoHLbf4FB3dMKg5sDRBjDDaK5AuKhzF6xB6cZAS6BaBa1ruqqsKE8EPRFL2G8DskceRTy2ePRzY24pZ3Jq5U');
    await user.click(screen.getByRole('button', { name: /save on-chain config/i }));

    expect(await screen.findByText(/Private key material rejected/i)).toBeInTheDocument();
  });
});