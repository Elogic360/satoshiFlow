export type SatoshiFlowErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'QUOTE_EXPIRED'
  | 'INVALID_STATE_TRANSITION'
  | 'SIMULATION_DISABLED'
  | 'PAYMENT_REQUIRED'
  | 'CONFIG_ERROR'
  | 'INTERNAL';

export interface SatoshiFlowErrorOptions {
  code: SatoshiFlowErrorCode;
  message: string;
  statusCode?: number;
  details?: Record<string, unknown>;
  /** Optional response headers (e.g. WWW-Authenticate for L402). */
  headers?: Record<string, string>;
  cause?: unknown;
}

export class SatoshiFlowError extends Error {
  readonly code: SatoshiFlowErrorCode;
  readonly statusCode: number;
  readonly details: Record<string, unknown>;
  readonly headers: Record<string, string>;

  constructor(options: SatoshiFlowErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'SatoshiFlowError';
    this.code = options.code;
    this.statusCode = options.statusCode ?? defaultStatusCode(options.code);
    this.details = options.details !== undefined ? options.details : {};
    this.headers = options.headers !== undefined ? options.headers : {};
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      statusCode: this.statusCode,
      details: this.details,
    };
  }
}

function defaultStatusCode(code: SatoshiFlowErrorCode): number {
  switch (code) {
    case 'INVALID_ARGUMENT':
      return 400;
    case 'UNAUTHORIZED':
      return 401;
    case 'FORBIDDEN':
    case 'SIMULATION_DISABLED':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'PAYMENT_REQUIRED':
      return 402;
    case 'CONFLICT':
    case 'IDEMPOTENCY_CONFLICT':
    case 'INVALID_STATE_TRANSITION':
      return 409;
    case 'QUOTE_EXPIRED':
      return 410;
    case 'CONFIG_ERROR':
    case 'INTERNAL':
    default:
      return 500;
  }
}

export class ConfigError extends SatoshiFlowError {
  constructor(message: string, details?: Record<string, unknown>) {
    super({
      code: 'CONFIG_ERROR',
      message,
      statusCode: 500,
      ...(details !== undefined ? { details } : {}),
    });
    this.name = 'ConfigError';
  }
}

export class InvalidStateTransitionError extends SatoshiFlowError {
  constructor(message: string, details?: Record<string, unknown>) {
    super({
      code: 'INVALID_STATE_TRANSITION',
      message,
      statusCode: 409,
      ...(details !== undefined ? { details } : {}),
    });
    this.name = 'InvalidStateTransitionError';
  }
}

export class SimulationDisabledError extends SatoshiFlowError {
  constructor(message = 'Simulation endpoints are disabled outside lab environments') {
    super({ code: 'SIMULATION_DISABLED', message, statusCode: 403 });
    this.name = 'SimulationDisabledError';
  }
}
