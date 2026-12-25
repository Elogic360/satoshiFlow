import { describe, expect, it } from 'vitest';
import { generateRequestId, resolveRequestId, correlationFields } from './correlation.js';

describe('@satoshiflow/observability correlation', () => {
  it('mints request ids with prefix', () => {
    expect(generateRequestId()).toMatch(/^req_[a-f0-9]{24}$/);
  });

  it('accepts well-formed inbound ids and rejects junk', () => {
    expect(resolveRequestId('req_abc12345')).toBe('req_abc12345');
    expect(resolveRequestId('short')).toMatch(/^req_/);
    expect(resolveRequestId('x'.repeat(200))).toMatch(/^req_/);
    expect(resolveRequestId(undefined, 'corr_abc12345')).toBe('corr_abc12345');
  });

  it('exposes matching request_id and correlation_id', () => {
    expect(correlationFields('req_1')).toEqual({
      request_id: 'req_1',
      correlation_id: 'req_1',
    });
  });
});
