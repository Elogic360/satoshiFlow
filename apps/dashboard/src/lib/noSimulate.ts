/** Paths and UI patterns that must never appear in the merchant dashboard. */
export const FORBIDDEN_API_PATH_FRAGMENTS = ['/confirm', '/simulate'] as const;

export const FORBIDDEN_UI_LABELS = [
  'simulate settle',
  'simulate',
  'confirm payment',
] as const;

export function sourceContainsForbiddenControls(source: string): string[] {
  const hits: string[] = [];
  for (const fragment of FORBIDDEN_API_PATH_FRAGMENTS) {
    if (source.includes(fragment)) {
      hits.push(fragment);
    }
  }
  for (const label of FORBIDDEN_UI_LABELS) {
    if (source.toLowerCase().includes(label)) {
      hits.push(label);
    }
  }
  return hits;
}