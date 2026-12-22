import {
  errorFromHttpResponse,
  SatoshiFlowApiError,
  SatoshiFlowNetworkError,
  SatoshiFlowRateLimitError,
} from './errors.js';

export interface HttpRequestOptions {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** When true, 429/5xx retries are allowed (safe for GET or Idempotency-Key POSTs). */
  idempotent?: boolean;
}

export interface HttpClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl: typeof fetch;
  maxRetries: number;
  initialBackoffMs: number;
  maxBackoffMs: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class HttpClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly initialBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl;
    this.maxRetries = options.maxRetries;
    this.initialBackoffMs = options.initialBackoffMs;
    this.maxBackoffMs = options.maxBackoffMs;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async request<T>(options: HttpRequestOptions): Promise<T> {
    const method = options.method.toUpperCase();
    const hasIdempotencyKey = Boolean(options.headers?.['Idempotency-Key']);
    const idempotent =
      options.idempotent ??
      (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || hasIdempotencyKey);

    let attempt = 0;
    let lastError: Error | undefined;

    while (attempt <= this.maxRetries) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${options.path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(options.headers ?? {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        });

        if (response.status === 204) {
          return undefined as T;
        }

        const text = await response.text();
        let parsed: unknown = null;
        if (text) {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = text;
          }
        }

        if (!response.ok) {
          const error = errorFromHttpResponse(
            method,
            options.path,
            response.status,
            parsed,
            response.headers,
          );
          const canRetry = idempotent && error.retryable && attempt < this.maxRetries;
          if (!canRetry) {
            throw error;
          }
          lastError = error;
          await this.backoff(
            attempt,
            error instanceof SatoshiFlowRateLimitError ? error : undefined,
          );
          attempt += 1;
          continue;
        }

        return parsed as T;
      } catch (error) {
        if (error instanceof SatoshiFlowApiError) {
          throw error;
        }
        const networkError =
          error instanceof SatoshiFlowNetworkError
            ? error
            : new SatoshiFlowNetworkError(
                `Network error calling ${method} ${options.path}`,
                error,
              );
        const canRetry = idempotent && attempt < this.maxRetries;
        if (!canRetry) {
          throw networkError;
        }
        lastError = networkError;
        await this.backoff(attempt);
        attempt += 1;
      }
    }

    throw lastError ?? new SatoshiFlowNetworkError(`Exhausted retries for ${method} ${options.path}`);
  }

  private async backoff(
    attempt: number,
    rateLimit?: SatoshiFlowRateLimitError,
  ): Promise<void> {
    const retryAfterMs =
      rateLimit?.retryAfterSeconds !== undefined
        ? rateLimit.retryAfterSeconds * 1000
        : undefined;
    const exp = Math.min(this.maxBackoffMs, this.initialBackoffMs * 2 ** attempt);
    const jitter = Math.floor(Math.random() * Math.max(1, exp * 0.2));
    const delay = retryAfterMs !== undefined ? Math.max(retryAfterMs, exp) : exp + jitter;
    await this.sleep(delay);
  }
}
