import { describe, expect, it } from 'vitest';
import {
  containsPrivateKeyMaterial,
  lightningWalletConfigSchema,
  onchainWalletConfigSchema,
} from './wallets.js';

describe('private key rejection', () => {
  it('detects xprv / tprv / zprv / vprv', () => {
    expect(containsPrivateKeyMaterial('xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi')).toBe(true);
    expect(containsPrivateKeyMaterial('tprv8ZgxMBicQKsPd7Uf69XL1XwhmjHopUGep8GuEiJDZmbQz6o58LinnibErATgwzL6f9zRChcK65bmJR6ybn6QAC6FjhddjNjA8S786kqQjAx')).toBe(true);
    expect(containsPrivateKeyMaterial('zprvAWgYBBk7JR8Gjpa1PRQYn2bM7UCAkRyXLZjwuaci6VMYeZGd6Dq9ftjGPeSZqir7bRNg6XFp7iXLre5AXwzGRTqVV2PXdBwAQKeJGx3jj3H')).toBe(true);
    expect(containsPrivateKeyMaterial('vprv9DMWoyN8dYGCXmmnFhTDYFbdHm9WNmMhVibzrP1H5D8JZC5nDnpRaYTbWHvuCG5CfeTZbwCwjU6JSG55zXH67Hz3V1pYY7MfXqy8dW4G3')).toBe(true);
  });

  it('detects BIP39 mnemonic length', () => {
    const mnemonic =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    expect(containsPrivateKeyMaterial(mnemonic)).toBe(true);
  });

  it('allows watch-only xpub descriptors', () => {
    const xpub =
      'xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmH';
    expect(containsPrivateKeyMaterial(xpub)).toBe(false);
    expect(() =>
      onchainWalletConfigSchema.parse({
        descriptor: xpub,
        network: 'regtest',
      }),
    ).not.toThrow();
  });

  it('rejects private descriptors via schema', () => {
    expect(() =>
      onchainWalletConfigSchema.parse({
        descriptor: 'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi',
      }),
    ).toThrow(/Private key material/);
  });

  it('rejects admin.macaroon hints', () => {
    expect(() =>
      lightningWalletConfigSchema.parse({
        nodePubkey: '02'.padEnd(66, 'a'),
        endpoint: 'https://127.0.0.1:8080',
        credentialHex: 'deadbeefadmin.macarooncafe',
        allowedScopes: ['invoices:read'],
      }),
    ).toThrow(/admin\.macaroon/);
  });
});
