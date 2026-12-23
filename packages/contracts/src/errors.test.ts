import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  SatoshiFlowError,
  SimulationDisabledError,
} from './errors.js';
import { assertPaymentTransition } from './transitions.js';

describe('@satoshiflow/contracts errors', () => {
  it('serializes SatoshiFlowError for API responses', () => {
    const err = new SatoshiFlowError({
      code: 'NOT_FOUND',
      message: 'payment missing',
      details: { paymentId: 'pay_1' },
    });
    expect(err.statusCode).toBe(404);
    expect(err.toJSON()).toMatchObject({
      code: 'NOT_FOUND',
      message: 'payment missing',
      details: { paymentId: 'pay_1' },
    });
  });

  it('marks simulation as forbidden outside lab', () => {
    const err = new SimulationDisabledError();
    expect(err.code).toBe('SIMULATION_DISABLED');
    expect(err.statusCode).toBe(403);
  });

  it('throws on illegal payment transitions', () => {
    expect(() => assertPaymentTransition('CREATED', 'PAID')).toThrow(/CREATED → PAID/);
  });

  it('uses ConfigError for environment failures', () => {
    const err = new ConfigError('missing DATABASE_URL');
    expect(err).toBeInstanceOf(SatoshiFlowError);
    expect(err.code).toBe('CONFIG_ERROR');
  });
});
