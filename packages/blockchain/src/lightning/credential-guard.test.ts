import { describe, expect, it } from 'vitest';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import {
  assertLeastPrivilegeCredentials,
  isForbiddenLightningPermission,
} from './credential-guard.js';

describe('credential-guard', () => {
  it('accepts scoped LND invoice permissions', () => {
    const result = assertLeastPrivilegeCredentials({
      implementation: 'LND',
      credential: 'ab'.repeat(32),
      credentialLabel: 'invoices.macaroon',
      declaredPermissions: [
        'invoices:read',
        'invoices:write',
        'info:read',
        'offchain:read',
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.normalizedPermissions).toContain('invoices:write');
  });

  it('rejects admin.macaroon labels', () => {
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'ab'.repeat(32),
        credentialLabel: 'admin.macaroon',
        declaredPermissions: ['invoices:read'],
      }),
    ).toThrow(SatoshiFlowError);
  });

  it('rejects offchain:write and onchain:write', () => {
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'cd'.repeat(32),
        credentialLabel: 'custom.macaroon',
        declaredPermissions: ['invoices:read', 'offchain:write'],
      }),
    ).toThrow(/offchain:write/);

    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'cd'.repeat(32),
        declaredPermissions: ['onchain:write'],
      }),
    ).toThrow(/onchain:write/);
  });

  it('rejects pay and sendcoins tokens', () => {
    expect(isForbiddenLightningPermission('pay')).toBe(true);
    expect(isForbiddenLightningPermission('sendcoins')).toBe(true);
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'ef'.repeat(32),
        declaredPermissions: ['pay'],
      }),
    ).toThrow(/pay/);
  });

  it('accepts CLN invoice/read runes and rejects pay/withdraw', () => {
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'CLN',
        credential: 'AbCdEfGh==',
        declaredPermissions: ['getinfo', 'invoice', 'listinvoices', 'decode'],
      }),
    ).not.toThrow();

    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'CLN',
        credential: 'method=invoice&method=pay',
        declaredPermissions: ['invoice', 'pay'],
      }),
    ).toThrow(/pay/);

    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'CLN',
        credential: 'method^withdraw',
        declaredPermissions: ['withdraw'],
      }),
    ).toThrow(/withdraw/);
  });
});
