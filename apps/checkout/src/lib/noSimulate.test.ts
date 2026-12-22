import { describe, expect, it } from 'vitest';
import { assertNoSimulateControls, findSimulateViolations } from './noSimulate.js';

describe('noSimulate', () => {
  it('flags simulate and /confirm patterns', () => {
    const hits = findSimulateViolations('Simulate Customer Scan and POST /confirm');
    expect(hits.length).toBeGreaterThan(0);
  });

  it('passes clean checkout copy', () => {
    expect(() => assertNoSimulateControls('Verify PSBT with the API')).not.toThrow();
  });
});