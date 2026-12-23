import { describe, expect, it } from 'vitest';
import { extractPayToMany } from './payToMany.js';

describe('extractPayToMany', () => {
  it('reads nested payToMany export block from API JSON', () => {
    const result = extractPayToMany({
      kind: 'DUAL_OUTPUT',
      payToMany: {
        electrumPayToMany: 'addr, 1.0',
        sparrowCsv: 'addr,1.0',
        bitcoinCoreOutputs: { addr: '1.0' },
        instructions: ['step'],
      },
    });
    expect(result?.electrumPayToMany).toBe('addr, 1.0');
    expect(result?.instructions).toEqual(['step']);
  });
});