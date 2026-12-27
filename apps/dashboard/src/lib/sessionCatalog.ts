const MANDATE_IDS_KEY = 'sf_dashboard_mandate_ids';
const MICROCREDIT_IDS_KEY = 'sf_dashboard_microcredit_ids';

function readIds(key: string): string[] {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]): void {
  sessionStorage.setItem(key, JSON.stringify([...new Set(ids)]));
}

export function rememberMandateId(id: string): void {
  writeIds(MANDATE_IDS_KEY, [...readIds(MANDATE_IDS_KEY), id]);
}

export function rememberedMandateIds(): string[] {
  return readIds(MANDATE_IDS_KEY);
}

export function rememberMicroCreditAccountId(id: string): void {
  writeIds(MICROCREDIT_IDS_KEY, [...readIds(MICROCREDIT_IDS_KEY), id]);
}

export function rememberedMicroCreditAccountIds(): string[] {
  return readIds(MICROCREDIT_IDS_KEY);
}
