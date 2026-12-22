export interface WalletValidationIssue {
  field: 'descriptor' | 'credentialHex' | 'credentialLabel';
  message: string;
}

const PRIVATE_KEY_DESCRIPTOR_PATTERN =
  /(?:xprv|tprv|yprv|zprv|Ltpv|Mtub)[1-9A-HJ-NP-Za-km-z]+|\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/i;

export function validateWatchOnlyDescriptor(descriptor: string): WalletValidationIssue | null {
  const trimmed = descriptor.trim();
  if (trimmed.length < 8) {
    return { field: 'descriptor', message: 'Descriptor or xpub is required.' };
  }
  if (PRIVATE_KEY_DESCRIPTOR_PATTERN.test(trimmed)) {
    return {
      field: 'descriptor',
      message:
        'Private key material is not accepted. Use a watch-only xpub or output descriptor only.',
    };
  }
  if (/\bseed\b/i.test(trimmed) || /\bmnemonic\b/i.test(trimmed)) {
    return {
      field: 'descriptor',
      message: 'Seeds and mnemonics are not accepted — watch-only config only.',
    };
  }
  return null;
}

export function mentionsAdminMacaroon(value: string): boolean {
  return /admin\.macaroon/i.test(value);
}

export function validateLightningCredentials(
  credentialHex: string,
  credentialLabel: string,
): WalletValidationIssue | null {
  if (mentionsAdminMacaroon(credentialLabel)) {
    return {
      field: 'credentialLabel',
      message: 'admin.macaroon is not allowed. Use a scoped macaroon or CLN rune.',
    };
  }
  if (mentionsAdminMacaroon(credentialHex)) {
    return {
      field: 'credentialHex',
      message: 'Credential must not reference admin.macaroon — paste scoped hex only.',
    };
  }
  const hex = credentialHex.trim();
  if (hex.length < 16) {
    return { field: 'credentialHex', message: 'Credential hex is too short.' };
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    return { field: 'credentialHex', message: 'Credential must be hex-encoded.' };
  }
  return null;
}