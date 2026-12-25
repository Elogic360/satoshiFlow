import type { NwcConnectionParams } from './types.js';

/**
 * Parse a nostr+walletconnect:// URI.
 * Never log the returned `secret`.
 */
export function parseNwcUri(uri: string): NwcConnectionParams {
  const trimmed = uri.trim();
  if (!trimmed.toLowerCase().startsWith('nostr+walletconnect://')) {
    throw new Error('INVALID_URI: expected nostr+walletconnect:// scheme');
  }

  let parsed: URL;
  try {
    // URL parser needs a known scheme; normalize for WHATWG URL
    parsed = new URL(trimmed.replace(/^nostr\+walletconnect:\/\//i, 'https://'));
  } catch {
    throw new Error('INVALID_URI: malformed NWC URI');
  }

  const pubkey = parsed.hostname || parsed.pathname.replace(/^\//, '');
  if (!/^[0-9a-fA-F]{64}$/.test(pubkey)) {
    throw new Error('INVALID_URI: wallet pubkey must be 64 hex chars');
  }

  const secret = parsed.searchParams.get('secret');
  if (!secret || secret.length < 16) {
    throw new Error('INVALID_URI: missing or short secret');
  }

  const relays: string[] = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key === 'relay' && value) {
      relays.push(value);
    }
  }
  if (relays.length === 0) {
    throw new Error('INVALID_URI: at least one relay is required');
  }

  const lud16 = parsed.searchParams.get('lud16') ?? undefined;

  const firstRelay = relays[0];
  if (!firstRelay) {
    throw new Error('INVALID_URI: at least one relay is required');
  }

  return {
    pubkey: pubkey.toLowerCase(),
    relays,
    secret,
    ...(lud16 ? { lud16 } : {}),
    relay: firstRelay,
  };
}

/** Redact secret from any string that might contain an NWC URI (for logs). */
export function redactNwcSecrets(value: string): string {
  return value
    .replace(/(nostr\+walletconnect:\/\/[0-9a-fA-F]{64}\?[^&\s]*secret=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(secret=)[^&\s]+/gi, '$1[REDACTED]');
}

/** Public-safe summary — never includes secret. */
export function nwcPublicHint(params: NwcConnectionParams): {
  pubkey: string;
  relays: string[];
  lud16?: string;
} {
  return {
    pubkey: params.pubkey,
    relays: [...params.relays],
    ...(params.lud16 ? { lud16: params.lud16 } : {}),
  };
}
