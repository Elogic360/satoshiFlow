export type SatoshiFlowApiErrorCode =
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
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'NETWORK'
  | 'WEBHOOK_SIGNATURE_INVALID'
  | 'UNKNOWN';

export interface SatoshiFlowErrorBody {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  request_id?: string;
}

/**
 * Typed HTTP / SDK error hierarchy for `@satoshiflow/sdk-js`.
 * Distinct from server-side `@satoshiflow/contracts` SatoshiFlowError.
 */
export class SatoshiFlowApiError extends Error {
  readonly status: number;
  readonly code: SatoshiFlowApiErrorCode;
  readonly body: unknown;
  readonly requestId: string | undefined;
  readonly details: Record<string, unknown>;

  constructor(
    message: string,
    options: {
      status: number;
      code?: SatoshiFlowApiErrorCode;
      body?: unknown;
      requestId?: string;
      details?: Record<string, unknown>;
      cause?: unknown;
    },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'SatoshiFlowApiError';
    this.status = options.status;
    this.code = options.code ?? mapStatusToCode(options.status);
    this.body = options.body ?? null;
    this.requestId = options.requestId;
    this.details = options.details ?? {};
  }

  get retryable(): boolean {
    return this.status === 429 || this.status >= 500;
  }
}

export class SatoshiFlowAuthError extends SatoshiFlowApiError {
  constructor(message: string, options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & { code?: SatoshiFlowApiErrorCode }) {
    super(message, { ...options, code: options.code ?? 'UNAUTHORIZED' });
    this.name = 'SatoshiFlowAuthError';
  }
}

export class SatoshiFlowNotFoundError extends SatoshiFlowApiError {
  constructor(message: string, options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & { code?: SatoshiFlowApiErrorCode }) {
    super(message, { ...options, code: options.code ?? 'NOT_FOUND' });
    this.name = 'SatoshiFlowNotFoundError';
  }
}

export class SatoshiFlowConflictError extends SatoshiFlowApiError {
  constructor(message: string, options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & { code?: SatoshiFlowApiErrorCode }) {
    super(message, {
      ...options,
      code: options.code ?? (options.status === 409 ? 'CONFLICT' : 'CONFLICT'),
    });
    this.name = 'SatoshiFlowConflictError';
  }
}

export class SatoshiFlowRateLimitError extends SatoshiFlowApiError {
  readonly retryAfterSeconds: number | undefined;

  constructor(
    message: string,
    options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & {
      code?: SatoshiFlowApiErrorCode;
      retryAfterSeconds?: number;
    },
  ) {
    super(message, { ...options, code: options.code ?? 'RATE_LIMITED', status: options.status || 429 });
    this.name = 'SatoshiFlowRateLimitError';
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export class SatoshiFlowValidationError extends SatoshiFlowApiError {
  constructor(message: string, options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & { code?: SatoshiFlowApiErrorCode }) {
    super(message, { ...options, code: options.code ?? 'INVALID_ARGUMENT' });
    this.name = 'SatoshiFlowValidationError';
  }
}

export class SatoshiFlowPaymentRequiredError extends SatoshiFlowApiError {
  readonly wwwAuthenticate: string | undefined;

  constructor(
    message: string,
    options: Omit<ConstructorParameters<typeof SatoshiFlowApiError>[1], 'code'> & {
      code?: SatoshiFlowApiErrorCode;
      wwwAuthenticate?: string;
    },
  ) {
    super(message, { ...options, code: options.code ?? 'PAYMENT_REQUIRED', status: options.status || 402 });
    this.name = 'SatoshiFlowPaymentRequiredError';
    this.wwwAuthenticate = options.wwwAuthenticate;
  }
}

export class SatoshiFlowNetworkError extends SatoshiFlowApiError {
  constructor(message: string, cause?: unknown) {
    super(message, { status: 0, code: 'NETWORK', cause });
    this.name = 'SatoshiFlowNetworkError';
  }
}

export class SatoshiFlowWebhookSignatureError extends SatoshiFlowApiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, {
      status: 400,
      code: 'WEBHOOK_SIGNATURE_INVALID',
      ...(details !== undefined ? { details } : {}),
    });
    this.name = 'SatoshiFlowWebhookSignatureError';
  }
}

function mapStatusToCode(status: number): SatoshiFlowApiErrorCode {
  if (status === 400) return 'INVALID_ARGUMENT';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 402) return 'PAYMENT_REQUIRED';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 410) return 'QUOTE_EXPIRED';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'INTERNAL';
  return 'UNKNOWN';
}

export function errorFromHttpResponse(
  method: string,
  path: string,
  status: number,
  body: unknown,
  headers?: Headers,
): SatoshiFlowApiError {
  const envelope = extractErrorBody(body);
  const code = normalizeCode(envelope?.code, status);
  const message =
    envelope?.message ??
    `SatoshiFlow API ${method} ${path} failed with status ${status}`;
  const requestId =
    envelope?.request_id ?? headers?.get('x-request-id') ?? undefined;
  const base = {
    status,
    code,
    body,
    ...(requestId !== undefined ? { requestId } : {}),
    ...(envelope?.details !== undefined ? { details: envelope.details } : {}),
  };

  if (status === 401 || status === 403) {
    return new SatoshiFlowAuthError(message, base);
  }
  if (status === 402 || code === 'PAYMENT_REQUIRED') {
    const wwwAuthenticate =
      headers?.get('www-authenticate') ?? headers?.get('WWW-Authenticate') ?? undefined;
    return new SatoshiFlowPaymentRequiredError(message, {
      ...base,
      ...(wwwAuthenticate !== undefined ? { wwwAuthenticate } : {}),
    });
  }
  if (status === 404) {
    return new SatoshiFlowNotFoundError(message, base);
  }
  if (status === 409 || code === 'IDEMPOTENCY_CONFLICT' || code === 'INVALID_STATE_TRANSITION') {
    return new SatoshiFlowConflictError(message, base);
  }
  if (status === 429) {
    const retryAfter = headers?.get('retry-after');
    const retryAfterSeconds = retryAfter ? Number(retryAfter) : undefined;
    return new SatoshiFlowRateLimitError(message, {
      ...base,
      ...(retryAfterSeconds !== undefined && Number.isFinite(retryAfterSeconds)
        ? { retryAfterSeconds }
        : {}),
    });
  }
  if (status === 400) {
    return new SatoshiFlowValidationError(message, base);
  }
  return new SatoshiFlowApiError(message, base);
}

function extractErrorBody(body: unknown): SatoshiFlowErrorBody | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (record['error'] && typeof record['error'] === 'object') {
    return record['error'] as SatoshiFlowErrorBody;
  }
  return record as SatoshiFlowErrorBody;
}

function normalizeCode(raw: string | undefined, status: number): SatoshiFlowApiErrorCode {
  if (!raw) {
    return mapStatusToCode(status);
  }
  const known: SatoshiFlowApiErrorCode[] = [
    'INVALID_ARGUMENT',
    'UNAUTHORIZED',
    'FORBIDDEN',
    'NOT_FOUND',
    'CONFLICT',
    'IDEMPOTENCY_CONFLICT',
    'QUOTE_EXPIRED',
    'INVALID_STATE_TRANSITION',
    'SIMULATION_DISABLED',
    'PAYMENT_REQUIRED',
    'CONFIG_ERROR',
    'RATE_LIMITED',
    'INTERNAL',
    'NETWORK',
    'WEBHOOK_SIGNATURE_INVALID',
    'UNKNOWN',
  ];
  return (known as string[]).includes(raw) ? (raw as SatoshiFlowApiErrorCode) : mapStatusToCode(status);
}
