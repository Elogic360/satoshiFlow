import { createHash } from 'node:crypto';
import type { BitcoinRpcClient } from './rpc-client.js';
import type { BitcoinNetwork, OutputScriptType } from './types.js';

const EXTENDED_PRIVATE_KEY = /(^|[^a-z0-9])(xprv|tprv|zprv|vprv|yprv|uprv)/i;
const WIF_KEY = /(^|[^a-zA-Z0-9])[5KL][1-9A-HJ-NP-Za-km-z]{50,51}($|[^a-zA-Z0-9])/;

/** BIP380 descriptor charset */
const DESCRIPTOR_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** SLIP-132 → BIP32 version bytes (mainnet/testnet public only). */
const SLIP132_TO_BIP32: Record<string, string> = {
  // zpub (BIP84 mainnet) → xpub
  '04b24746': '0488b21e',
  // ypub (BIP49 mainnet) → xpub
  '049d7cb2': '0488b21e',
  // vpub (BIP84 testnet/regtest) → tpub
  '045f1cf6': '043587cf',
  // upub (BIP49 testnet/regtest) → tpub
  '044a5262': '043587cf',
};

export class DescriptorValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DescriptorValidationError';
    this.code = code;
  }
}

export function containsPrivateKeyMaterial(value: string): boolean {
  const normalized = value.trim();
  if (EXTENDED_PRIVATE_KEY.test(normalized) || WIF_KEY.test(normalized)) {
    return true;
  }
  const words = normalized.toLowerCase().split(/\s+/).filter(Boolean);
  if ([12, 15, 18, 21, 24].includes(words.length) && words.every((w) => /^[a-z]+$/.test(w))) {
    return true;
  }
  return false;
}

function base58Decode(input: string): Buffer {
  let num = 0n;
  for (const char of input) {
    const idx = BASE58_ALPHABET.indexOf(char);
    if (idx < 0) {
      throw new DescriptorValidationError('INVALID_BASE58', `Invalid base58 character in key material`);
    }
    num = num * 58n + BigInt(idx);
  }
  const hex = num.toString(16).padStart(50 * 2, '0');
  let bytes = Buffer.from(hex.length % 2 === 0 ? hex : `0${hex}`, 'hex');
  // Preserve leading zeros
  let leading = 0;
  for (const char of input) {
    if (char === '1') leading += 1;
    else break;
  }
  if (leading > 0) {
    bytes = Buffer.concat([Buffer.alloc(leading, 0), bytes]);
  }
  // Trim to payload+checksum typical length if oversized padding
  if (bytes.length > 82) {
    bytes = bytes.subarray(bytes.length - 82);
  }
  return bytes;
}

function base58Encode(payload: Buffer): string {
  let num = BigInt(`0x${payload.toString('hex')}`);
  let encoded = '';
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  for (const byte of payload) {
    if (byte === 0) encoded = `1${encoded}`;
    else break;
  }
  return encoded;
}

function base58CheckEncode(versionedPayload: Buffer): string {
  const checksum = createHash('sha256')
    .update(createHash('sha256').update(versionedPayload).digest())
    .digest()
    .subarray(0, 4);
  return base58Encode(Buffer.concat([versionedPayload, checksum]));
}

/**
 * Normalize SLIP-132 public keys (zpub/vpub/ypub/upub) to BIP32 xpub/tpub
 * so Bitcoin Core descriptors accept them.
 */
export function normalizeExtendedPublicKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[xyztvYuU]pub[1-9A-HJ-NP-Za-km-z]{100,120}$/.test(trimmed)) {
    return trimmed;
  }
  const decoded = base58Decode(trimmed);
  if (decoded.length < 78) {
    return trimmed;
  }
  // base58check: 78-byte payload + 4-byte checksum (typical)
  const payload =
    decoded.length >= 82 ? decoded.subarray(0, decoded.length - 4) : decoded.subarray(0, 78);
  if (payload.length !== 78) {
    return trimmed;
  }
  const versionHex = payload.subarray(0, 4).toString('hex');
  const mapped = SLIP132_TO_BIP32[versionHex];
  if (mapped === undefined) {
    return trimmed;
  }
  const rewritten = Buffer.concat([Buffer.from(mapped, 'hex'), payload.subarray(4)]);
  return base58CheckEncode(rewritten);
}

function normalizeKeysInDescriptor(descriptor: string): string {
  return descriptor.replace(
    /\b([xyztvYuU]pub[1-9A-HJ-NP-Za-km-z]{100,120})\b/g,
    (match) => normalizeExtendedPublicKey(match),
  );
}

/** BIP380 polymod checksum (see Bitcoin Core descriptors.md / BIP-380). */
function descriptorPolymod(values: number[]): bigint {
  const GENERATORS = [
    0xf5dee51989n,
    0xa9fdca3312n,
    0x1bab10e32dn,
    0x3706b1677an,
    0x644d626ffdn,
  ];
  let chk = 1n;
  for (const v of values) {
    const top = chk >> 35n;
    chk = ((chk & 0x7ffffffffn) << 5n) ^ BigInt(v);
    for (let i = 0; i < 5; i += 1) {
      if (((top >> BigInt(i)) & 1n) !== 0n) {
        const gen = GENERATORS[i];
        if (gen !== undefined) {
          chk ^= gen;
        }
      }
    }
  }
  return chk;
}

/**
 * Compute BIP380 8-character descriptor checksum for `desc` without `#checksum`.
 * Prefer `getdescriptorinfo` when talking to bitcoind; this is for offline normalize.
 */
export function computeDescriptorChecksum(descriptorWithoutChecksum: string): string {
  return computeDescriptorChecksumCore(descriptorWithoutChecksum);
}

function computeDescriptorChecksumCore(desc: string): string {
  const INPUT_CHARSET =
    '0123456789()[],\'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#"\\ ';
  const symbols: number[] = [];
  let grouped = 0;
  let pending = 0;
  for (const char of desc) {
    const pos = INPUT_CHARSET.indexOf(char);
    if (pos === -1) {
      throw new DescriptorValidationError(
        'INVALID_DESCRIPTOR_CHAR',
        `Invalid character in descriptor: ${JSON.stringify(char)}`,
      );
    }
    const cls = Math.floor(pos / 32);
    const val = pos % 32;
    // BIP-380: emit character symbol first, then the group symbol after every 3 chars.
    symbols.push(val);
    pending = pending * 3 + cls;
    grouped += 1;
    if (grouped === 3) {
      symbols.push(pending);
      pending = 0;
      grouped = 0;
    }
  }
  if (grouped > 0) {
    symbols.push(pending);
  }
  const polymod = descriptorPolymod([...symbols, 0, 0, 0, 0, 0, 0, 0, 0]) ^ 1n;
  let checksum = '';
  for (let i = 0; i < 8; i += 1) {
    const idx = Number((polymod >> (5n * (7n - BigInt(i)))) & 31n);
    checksum += DESCRIPTOR_CHARSET[idx] ?? '';
  }
  return checksum;
}

export function stripDescriptorChecksum(
  descriptor: string,
  options?: { verify?: boolean },
): string {
  const verify = options?.verify ?? true;
  const hashIdx = descriptor.lastIndexOf('#');
  if (hashIdx === -1) {
    return descriptor;
  }
  const maybeChecksum = descriptor.slice(hashIdx + 1);
  if (/^[a-z0-9]{8}$/i.test(maybeChecksum)) {
    const bare = descriptor.slice(0, hashIdx);
    if (verify) {
      const expected = computeDescriptorChecksumCore(bare);
      if (maybeChecksum.toLowerCase() !== expected) {
        throw new DescriptorValidationError(
          'INVALID_CHECKSUM',
          `Descriptor checksum mismatch: expected #${expected}, got #${maybeChecksum}`,
        );
      }
    }
    return bare;
  }
  return descriptor;
}

export function withDescriptorChecksum(descriptor: string): string {
  const trimmed = descriptor.trim();
  const hashIdx = trimmed.lastIndexOf('#');
  if (hashIdx !== -1) {
    const maybeChecksum = trimmed.slice(hashIdx + 1);
    if (/^[a-z0-9]{8}$/i.test(maybeChecksum)) {
      // Validates existing checksum via stripDescriptorChecksum
      const bare = stripDescriptorChecksum(trimmed, { verify: true });
      return `${bare}#${computeDescriptorChecksumCore(bare)}`;
    }
  }
  const bare = trimmed;
  const checksum = computeDescriptorChecksumCore(bare);
  return `${bare}#${checksum}`;
}

export function inferScriptTypeFromDescriptor(descriptor: string): OutputScriptType {
  const lower = descriptor.toLowerCase();
  if (lower.includes('tr(')) return 'P2TR';
  if (lower.includes('wsh(')) return 'P2WSH';
  if (lower.includes('wpkh(')) return 'P2WPKH';
  if (lower.includes('pkh(') || lower.includes('sh(')) return 'P2PKH';
  return 'P2WPKH';
}

export function detectNetworkFromKey(descriptor: string): BitcoinNetwork | null {
  if (/\b(tpub|vpub|upub)\b/i.test(descriptor)) return 'regtest';
  if (/\b(xpub|zpub|ypub)\b/i.test(descriptor)) return 'mainnet';
  return null;
}

export interface NormalizedWatchOnlyDescriptor {
  /** Descriptor with checksum, private-key-free, SLIP-132 normalized. */
  descriptor: string;
  scriptType: OutputScriptType;
  isRanged: boolean;
  hasPrivateKeys: false;
}

/**
 * Validate and normalize a merchant/platform watch-only descriptor or bare xpub/tpub/zpub/vpub.
 * NEVER accepts or stores private key material.
 */
export function normalizeWatchOnlyDescriptor(
  input: string,
  options?: {
    preferredScriptType?: OutputScriptType;
  },
): NormalizedWatchOnlyDescriptor {
  const raw = input.trim();
  if (raw.length < 8) {
    throw new DescriptorValidationError('DESCRIPTOR_TOO_SHORT', 'Descriptor is too short');
  }
  if (containsPrivateKeyMaterial(raw)) {
    throw new DescriptorValidationError(
      'PRIVATE_KEY_MATERIAL',
      'Private key material is forbidden. Provide a watch-only xpub/tpub/vpub/zpub or output descriptor only.',
    );
  }

  let body = stripDescriptorChecksum(normalizeKeysInDescriptor(raw));

  // Bare extended public key → wrap as ranged receive descriptor
  if (/^(xpub|tpub)[1-9A-HJ-NP-Za-km-z]{100,120}$/.test(body)) {
    const script = options?.preferredScriptType ?? 'P2WPKH';
    body = wrapExtendedKey(body, script);
  }

  // Ensure ranged receive path when descriptor uses /* or ends without range
  const isRanged = body.includes('/*') || /\/\*$/.test(body) || body.includes('*');

  const withChecksum = withDescriptorChecksum(body);
  return {
    descriptor: withChecksum,
    scriptType: inferScriptTypeFromDescriptor(withChecksum),
    isRanged,
    hasPrivateKeys: false,
  };
}

function wrapExtendedKey(xpub: string, scriptType: OutputScriptType): string {
  switch (scriptType) {
    case 'P2TR':
      return `tr(${xpub}/0/*)`;
    case 'P2WSH':
      return `wsh(pk(${xpub}/0/*))`;
    case 'P2PKH':
      return `pkh(${xpub}/0/*)`;
    case 'P2WPKH':
    default:
      return `wpkh(${xpub}/0/*)`;
  }
}

/**
 * Build a concrete (non-ranged) descriptor at a derivation index for deriveaddresses.
 * Replaces the final `/*` with `/<index>`.
 */
export function descriptorAtIndex(rangedDescriptor: string, index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new DescriptorValidationError('INVALID_INDEX', 'Derivation index must be a non-negative integer');
  }
  // Trust caller checksums (e.g. Bitcoin Core getdescriptorinfo); recompute locally after rewrite.
  const bare = stripDescriptorChecksum(rangedDescriptor, { verify: false });
  if (!bare.includes('/*')) {
    // Already concrete — return with checksum
    return withDescriptorChecksum(bare);
  }
  const concrete = bare.replace(/\/\*(?=[)#]|$)/, `/${index}`);
  return withDescriptorChecksum(concrete);
}

export interface DeriveAddressResult {
  address: string;
  derivationIndex: number;
  descriptor: string;
  scriptType: OutputScriptType;
}

export type AllocateDerivationIndex = () => Promise<number> | number;

/**
 * Derive a fresh receive address from a watch-only descriptor using Bitcoin Core
 * `deriveaddresses`, with an atomically allocated derivation index.
 */
export async function deriveWatchOnlyAddress(options: {
  rpc: Pick<BitcoinRpcClient, 'deriveaddresses' | 'getdescriptorinfo'>;
  descriptor: string;
  allocateIndex: AllocateDerivationIndex;
  preferredScriptType?: OutputScriptType;
}): Promise<DeriveAddressResult> {
  const normalized = normalizeWatchOnlyDescriptor(options.descriptor, {
    ...(options.preferredScriptType !== undefined
      ? { preferredScriptType: options.preferredScriptType }
      : {}),
  });

  // Prefer Core's checksum when available
  let descriptor = normalized.descriptor;
  try {
    const info = await options.rpc.getdescriptorinfo(
      stripDescriptorChecksum(normalized.descriptor, { verify: false }),
    );
    if (info.hasprivatekeys) {
      throw new DescriptorValidationError(
        'PRIVATE_KEY_MATERIAL',
        'Descriptor resolves to private keys; watch-only only',
      );
    }
    descriptor = info.descriptor.includes('#')
      ? info.descriptor
      : `${info.descriptor}#${info.checksum}`;
  } catch (error) {
    if (error instanceof DescriptorValidationError) {
      throw error;
    }
    // Offline / mocked path: keep local checksum
  }

  const index = await options.allocateIndex();
  const concrete = descriptorAtIndex(descriptor, index);
  const addresses = await options.rpc.deriveaddresses(concrete);
  const address = addresses[0];
  if (!address) {
    throw new DescriptorValidationError('DERIVE_FAILED', 'deriveaddresses returned no address');
  }

  return {
    address,
    derivationIndex: index,
    descriptor: concrete,
    scriptType: inferScriptTypeFromDescriptor(descriptor),
  };
}

