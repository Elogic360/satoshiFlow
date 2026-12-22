const FORBIDDEN_PATTERNS: ReadonlyArray<RegExp> = [
  /simulate\s+payment/i,
  /simulate\s+customer/i,
  /simulate\s+scan/i,
  /\/confirm\b/i,
];

const FORBIDDEN_LITERALS: ReadonlyArray<string> = [
  'Simulate Payment',
  'Simulate Customer Scan',
  '/confirm',
];

/** Returns forbidden simulate / fake-confirm strings found in haystack text. */
export function findSimulateViolations(haystack: string): string[] {
  const hits = new Set<string>();
  for (const literal of FORBIDDEN_LITERALS) {
    if (haystack.includes(literal)) {
      hits.add(literal);
    }
  }
  for (const pattern of FORBIDDEN_PATTERNS) {
    const match = haystack.match(pattern);
    if (match?.[0]) {
      hits.add(match[0]);
    }
  }
  return [...hits];
}

/** Assert checkout UI/source contains no simulate or frontend-only confirm controls. */
export function assertNoSimulateControls(haystack: string): void {
  const violations = findSimulateViolations(haystack);
  if (violations.length > 0) {
    throw new Error(`Forbidden simulate/confirm controls detected: ${violations.join(', ')}`);
  }
}