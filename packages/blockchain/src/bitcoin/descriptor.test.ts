import { describe, expect, it, vi } from 'vitest';
import {
  computeDescriptorChecksum,
  containsPrivateKeyMaterial,
  descriptorAtIndex,
  deriveWatchOnlyAddress,
  DescriptorValidationError,
  inferScriptTypeFromDescriptor,
  normalizeExtendedPublicKey,
  normalizeWatchOnlyDescriptor,
  stripDescriptorChecksum,
  withDescriptorChecksum,
} from './descriptor.js';

describe('watch-only descriptor validation', () => {
  it('rejects xprv / tprv / zprv / vprv', () => {
    expect(containsPrivateKeyMaterial('xprv9s21ZrQH143K25')).toBe(true);
    expect(
      containsPrivateKeyMaterial(
        'wpkh(tprv8ZgxMBicQKsPd7Uf69XL1XwhzbDjDrFAbHuXfKuEHx4HJxoKwK6y6q5xn6gR8)#deadbeef',
      ),
    ).toBe(true);
    expect(() =>
      normalizeWatchOnlyDescriptor(
        'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi',
      ),
    ).toThrow(DescriptorValidationError);
  });

  it('rejects WIF and BIP39 mnemonic material', () => {
    expect(
      containsPrivateKeyMaterial('5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ'),
    ).toBe(true);
    expect(
      containsPrivateKeyMaterial(
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      ),
    ).toBe(true);
  });

  it('accepts watch-only wpkh/tr/wsh descriptors', () => {
    const desc = "wpkh([00000000/84'/1'/0']tpubD6NzVbkrYhZ4XgiXtGrdW5XDAPFCL9h7we1vwNCpn8tQeyn4knKNik2oNQKgmUqY1fQe4eQF9ZpH6hYqK8abcd/0/*)";
    const normalized = normalizeWatchOnlyDescriptor(desc);
    expect(normalized.hasPrivateKeys).toBe(false);
    expect(normalized.descriptor.startsWith('wpkh(')).toBe(true);
    expect(normalized.descriptor.includes('#')).toBe(true);
    expect(normalized.scriptType).toBe('P2WPKH');
    expect(inferScriptTypeFromDescriptor('tr(tpub.../0/*)')).toBe('P2TR');
    expect(inferScriptTypeFromDescriptor('wsh(sortedmulti(2,...))')).toBe('P2WSH');
  });

  it('strips and re-attaches checksums', () => {
    const bare = 'wpkh(tpubD6NzVbkrYhZ4X/0/*)';
    const withCs = withDescriptorChecksum(bare);
    expect(withCs).toContain('#');
    expect(stripDescriptorChecksum(withCs)).toBe(bare);
  });

  it('matches BIP-380 vector raw(deadbeef)#89f8spxm', () => {
    expect(computeDescriptorChecksum('raw(deadbeef)')).toBe('89f8spxm');
    expect(withDescriptorChecksum('raw(deadbeef)')).toBe('raw(deadbeef)#89f8spxm');
    expect(stripDescriptorChecksum('raw(deadbeef)#89f8spxm')).toBe('raw(deadbeef)');
  });

  it('rejects invalid descriptor checksums', () => {
    expect(() => stripDescriptorChecksum('raw(deadbeef)#00000000')).toThrow(
      DescriptorValidationError,
    );
    try {
      stripDescriptorChecksum('raw(deadbeef)#00000000');
    } catch (error) {
      expect(error).toBeInstanceOf(DescriptorValidationError);
      expect((error as DescriptorValidationError).code).toBe('INVALID_CHECKSUM');
    }
  });

  it('builds concrete descriptor at derivation index', () => {
    const ranged = withDescriptorChecksum('wpkh(tpubD6NzVbkrYhZ4X/0/*)');
    const concrete = descriptorAtIndex(ranged, 7);
    expect(concrete).toContain('/0/7');
    expect(concrete).not.toContain('/*');
  });
});

describe('SLIP-132 normalization', () => {
  it('leaves standard xpub/tpub unchanged when version already BIP32', () => {
    // Synthetic short keys are not valid base58check — function returns input unchanged
    expect(normalizeExtendedPublicKey('not-a-key')).toBe('not-a-key');
  });
});

describe('deriveWatchOnlyAddress', () => {
  it('uses atomic index allocation and deriveaddresses', async () => {
    const allocateIndex = vi.fn().mockResolvedValue(3);
    const rpc = {
      getdescriptorinfo: vi.fn().mockResolvedValue({
        descriptor: 'wpkh(tpubTEST/0/*)',
        checksum: 'abcdefgh',
        isrange: true,
        issolvable: true,
        hasprivatekeys: false,
      }),
      deriveaddresses: vi.fn().mockResolvedValue(['bcrt1qmerchant0003']),
    };

    const result = await deriveWatchOnlyAddress({
      rpc,
      // Omit checksum — normalize recomputes BIP-380; Core mock may return a placeholder.
      descriptor: 'wpkh(tpubTEST/0/*)',
      allocateIndex,
    });

    expect(allocateIndex).toHaveBeenCalledOnce();
    expect(result.derivationIndex).toBe(3);
    expect(result.address).toBe('bcrt1qmerchant0003');
    expect(rpc.deriveaddresses).toHaveBeenCalled();
  });

  it('rejects descriptors that Core reports as having private keys', async () => {
    const rpc = {
      getdescriptorinfo: vi.fn().mockResolvedValue({
        descriptor: 'wpkh(tprv...)',
        checksum: 'abcdefgh',
        isrange: true,
        issolvable: true,
        hasprivatekeys: true,
      }),
      deriveaddresses: vi.fn(),
    };

    await expect(
      deriveWatchOnlyAddress({
        rpc,
        descriptor: 'wpkh(tpubSAFE/0/*)',
        allocateIndex: () => 0,
      }),
    ).rejects.toThrow(/private keys/i);
  });
});
