import { z } from 'zod';

export const OUTPUT_SCRIPT_TYPES = ['P2PKH', 'P2WPKH', 'P2WSH', 'P2TR'] as const;

/**
 * Reject private key material at the schema boundary.
 * xprv / tprv / zprv / vprv, WIF, and BIP39 mnemonics are forbidden.
 */
const EXTENDED_PRIVATE_KEY = /(^|[^a-z0-9])(xprv|tprv|zprv|vprv|yprv|uprv)/i;
/** Standalone WIF — avoid matching inside xpub/base58 noise. */
const WIF_KEY = /(^|[^a-zA-Z0-9])[5KL][1-9A-HJ-NP-Za-km-z]{50,51}($|[^a-zA-Z0-9])/;

export function containsPrivateKeyMaterial(value: string): boolean {
  const normalized = value.trim();
  if (EXTENDED_PRIVATE_KEY.test(normalized) || WIF_KEY.test(normalized)) {
    return true;
  }
  // BIP39-looking sequences: 12/15/18/21/24 space-separated words
  const words = normalized.toLowerCase().split(/\s+/).filter(Boolean);
  if ([12, 15, 18, 21, 24].includes(words.length) && words.every((w) => /^[a-z]+$/.test(w))) {
    return true;
  }
  return false;
}

export const onchainWalletConfigSchema = z
  .object({
    descriptor: z.string().min(8).max(2000),
    network: z.enum(['regtest', 'testnet', 'signet', 'mainnet']).default('regtest'),
    preferredScriptType: z.enum(OUTPUT_SCRIPT_TYPES).default('P2WPKH'),
  })
  .superRefine((value, ctx) => {
    if (containsPrivateKeyMaterial(value.descriptor)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['descriptor'],
        message:
          'Private key material is forbidden. Provide a watch-only xpub or output descriptor only.',
      });
    }
  });

export type OnchainWalletConfigRequest = z.infer<typeof onchainWalletConfigSchema>;

const ADMIN_MACAROON_HINT = /admin\.macaroon|admin macaroon|\bsuperuser\b/i;

export const lightningWalletConfigSchema = z
  .object({
    nodePubkey: z
      .string()
      .regex(/^[0-9a-fA-F]{66}$/, 'nodePubkey must be a 33-byte hex pubkey'),
    endpoint: z.string().url(),
    tlsCertFingerprint: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, 'tlsCertFingerprint must be SHA-256 hex')
      .optional(),
    /** Scoped macaroon/rune hex — never admin.macaroon */
    credentialHex: z.string().min(16).max(20_000),
    credentialLabel: z.string().min(1).max(120).optional(),
    implementation: z.enum(['LND', 'CLN']).default('LND'),
    allowedScopes: z.array(z.string()).min(1).default([
      'invoices:read',
      'invoices:write',
      'info:read',
      'offchain:read',
    ]),
  })
  .superRefine((value, ctx) => {
    if (ADMIN_MACAROON_HINT.test(value.credentialHex) || ADMIN_MACAROON_HINT.test(value.credentialLabel ?? '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentialHex'],
        message: 'admin.macaroon and over-scoped credentials are forbidden',
      });
    }
    const overScoped = value.allowedScopes.some(
      (scope) =>
        scope === '*' ||
        scope.toLowerCase().includes('admin') ||
        scope.toLowerCase() === 'uri:/' ||
        scope.toLowerCase().startsWith('address:'),
    );
    if (overScoped) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allowedScopes'],
        message: 'Lightning credential scopes exceed the allowlist',
      });
    }
  });

export type LightningWalletConfigRequest = z.infer<typeof lightningWalletConfigSchema>;

export const merchantWalletConfigResponseSchema = z.object({
  id: z.string(),
  merchantId: z.string(),
  onchainDescriptor: z.string().nullable(),
  onchainNetwork: z.string().nullable(),
  preferredScriptType: z.enum(OUTPUT_SCRIPT_TYPES).nullable(),
  derivationIndex: z.number().int().nonnegative(),
  lightningNodePubkey: z.string().nullable(),
  lightningEndpoint: z.string().nullable(),
  lightningTlsCertFingerprint: z.string().nullable(),
  lightningImplementation: z.string().nullable(),
  hasLightningCredential: z.boolean(),
  updatedAt: z.string().datetime(),
});

export type MerchantWalletConfigResponse = z.infer<typeof merchantWalletConfigResponseSchema>;
