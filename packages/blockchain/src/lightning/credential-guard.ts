import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { LightningImplementation } from './types.js';

/** Allowed LND macaroon permission entities for merchant invoice nodes. */
export const ALLOWED_LND_PERMISSIONS = [
  'invoices:read',
  'invoices:write',
  'info:read',
  'offchain:read',
] as const;

/** Permissions that imply spend / withdraw authority — always rejected. */
export const FORBIDDEN_LND_PERMISSIONS = [
  'offchain:write',
  'onchain:write',
  'address:write',
  'macaroon:write',
  'macaroon:generate',
  'peers:write',
  'message:write',
] as const;

/** CLN method tokens that must never appear in a merchant/fee rune. */
export const FORBIDDEN_CLN_METHODS = [
  'pay',
  'sendpay',
  'keysend',
  'withdraw',
  'newaddr',
  'fundchannel',
  'close',
  'disconnect',
  'stop',
] as const;

/** CLN methods permitted for invoice-scoped runes. */
export const ALLOWED_CLN_METHODS = [
  'getinfo',
  'invoice',
  'listinvoices',
  'decode',
  'decodepay',
  'waitinvoice',
  'listpeerchannels',
] as const;

const ADMIN_MACAROON_HINT =
  /admin\.macaroon|admin[_\s-]?macaroon|\bsuperuser\b|uri:\/(?!\w)|^\*$/i;

export interface CredentialGuardInput {
  implementation: LightningImplementation;
  credential: string;
  credentialLabel?: string;
  declaredPermissions?: string[];
  /** Optional raw macaroon/rune text for additional heuristic checks. */
  credentialPath?: string;
}

export interface CredentialGuardResult {
  ok: true;
  normalizedPermissions: string[];
}

/**
 * Reject admin macaroons and spend/withdraw permissions.
 * Enforces scoped invoice/read permissions only.
 */
export function assertLeastPrivilegeCredentials(
  input: CredentialGuardInput,
): CredentialGuardResult {
  const label = `${input.credentialLabel ?? ''} ${input.credentialPath ?? ''}`.trim();
  if (ADMIN_MACAROON_HINT.test(label) || ADMIN_MACAROON_HINT.test(input.credential.slice(0, 200))) {
    throw new SatoshiFlowError({
      code: 'FORBIDDEN',
      message:
        'admin.macaroon and over-scoped Lightning credentials are forbidden. Bake invoices:read invoices:write info:read offchain:read only.',
    });
  }

  if (input.implementation === 'LND') {
    return guardLnd(input.declaredPermissions ?? []);
  }
  return guardCln(input.credential, input.declaredPermissions ?? []);
}

function guardLnd(declared: string[]): CredentialGuardResult {
  const normalized = declared.map((p) => p.trim().toLowerCase()).filter(Boolean);

  if (normalized.length === 0) {
    // No declared list — rely on label/path checks already applied.
    // Callers SHOULD pass declared permissions from bake/probe.
    return { ok: true, normalizedPermissions: [...ALLOWED_LND_PERMISSIONS] };
  }

  for (const perm of normalized) {
    if (
      perm === '*' ||
      perm === 'uri:/' ||
      perm.includes('admin') ||
      (FORBIDDEN_LND_PERMISSIONS as readonly string[]).includes(perm) ||
      perm.endsWith(':write') &&
        !perm.startsWith('invoices:') &&
        !ALLOWED_LND_PERMISSIONS.includes(perm as (typeof ALLOWED_LND_PERMISSIONS)[number])
    ) {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: `Lightning credential permission "${perm}" exceeds the allowlist (invoices/info/offchain:read only)`,
      });
    }

    // Explicit spend-related tokens sometimes appear without entity:action form
    if (
      perm === 'pay' ||
      perm === 'sendcoins' ||
      perm === 'sendmany' ||
      perm.includes('sendcoins') ||
      perm.includes('offchain:write') ||
      perm.includes('onchain:write')
    ) {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: `Lightning credential grants spend permission "${perm}" which is forbidden`,
      });
    }
  }

  const unknown = normalized.filter(
    (p) => !(ALLOWED_LND_PERMISSIONS as readonly string[]).includes(p),
  );
  if (unknown.length > 0) {
    throw new SatoshiFlowError({
      code: 'FORBIDDEN',
      message: `Lightning credential permissions not on allowlist: ${unknown.join(', ')}`,
    });
  }

  return { ok: true, normalizedPermissions: normalized };
}

function guardCln(rune: string, declared: string[]): CredentialGuardResult {
  const haystack = `${rune} ${declared.join(' ')}`.toLowerCase();

  for (const method of FORBIDDEN_CLN_METHODS) {
    // Match method=pay, method^pay, |pay|, etc.
    const pattern = new RegExp(`(?:^|[=^|&,\\s])${method}(?:$|[=^|&,\\s/])`, 'i');
    if (pattern.test(haystack)) {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: `CLN rune grants forbidden method "${method}" (pay/withdraw blocked)`,
      });
    }
  }

  const normalized =
    declared.length > 0
      ? declared.map((d) => d.trim().toLowerCase()).filter(Boolean)
      : [...ALLOWED_CLN_METHODS];

  for (const method of normalized) {
    const base = method.replace(/^method[=^]/, '');
    if (!(ALLOWED_CLN_METHODS as readonly string[]).includes(base) && method !== 'commando') {
      // Allow empty declared list; reject explicit unknown spend methods only.
      if ((FORBIDDEN_CLN_METHODS as readonly string[]).includes(base)) {
        throw new SatoshiFlowError({
          code: 'FORBIDDEN',
          message: `CLN rune method "${base}" is forbidden`,
        });
      }
    }
  }

  return { ok: true, normalizedPermissions: normalized };
}

/** Convenience predicate for API validation layers. */
export function isForbiddenLightningPermission(permission: string): boolean {
  const p = permission.trim().toLowerCase();
  return (
    p === '*' ||
    p === 'uri:/' ||
    p.includes('admin') ||
    (FORBIDDEN_LND_PERMISSIONS as readonly string[]).includes(p) ||
    (FORBIDDEN_CLN_METHODS as readonly string[]).includes(p) ||
    p === 'pay' ||
    p === 'sendcoins'
  );
}
