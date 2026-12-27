import type { ApiKeyPublic } from '../api/types.js';

export function apiKeyBusinessLabel(key: Pick<ApiKeyPublic, 'businessName' | 'label' | 'name' | 'prefix'>): string {
  const business = key.businessName?.trim();
  if (business) {
    return business;
  }
  const label = key.label?.trim() || key.name?.trim();
  if (label) {
    return label;
  }
  return key.prefix;
}

export function apiKeyEnvPrefix(key: Pick<ApiKeyPublic, 'isLive' | 'prefix'>): string {
  if (key.prefix.startsWith('sf_live_') || key.prefix.startsWith('sf_test_')) {
    return key.prefix;
  }
  return `${key.isLive ? 'sf_live_' : 'sf_test_'}${key.prefix}`;
}
