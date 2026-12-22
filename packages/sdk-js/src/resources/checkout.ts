import type { HttpClient } from '../http.js';
import type { CheckoutStreamEvent, PublicCheckoutView } from '../types.js';

export interface CheckoutEventsHandlers {
  onEvent?: (event: CheckoutStreamEvent) => void;
  onComment?: (comment: string) => void;
  onError?: (error: unknown) => void;
}

export interface CheckoutEventsSubscription {
  close: () => void;
  done: Promise<void>;
}

export class CheckoutResource {
  constructor(
    private readonly http: HttpClient,
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch,
  ) {}

  async get(token: string): Promise<PublicCheckoutView> {
    return this.http.request<PublicCheckoutView>({
      method: 'GET',
      path: `/v1/checkout/${encodeURIComponent(token)}`,
    });
  }

  /** Absolute SSE URL for a public checkout token. */
  buildEventsUrl(token: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}/v1/checkout/${encodeURIComponent(token)}/events`;
  }

  /**
   * Consume the public checkout SSE stream.
   * Uses fetch streaming (Node 18+ / modern browsers). No auth required.
   */
  streamEvents(token: string, handlers: CheckoutEventsHandlers = {}): CheckoutEventsSubscription {
    const controller = new AbortController();
    const done = this.consume(token, handlers, controller.signal);
    return {
      close: () => controller.abort(),
      done,
    };
  }

  private async consume(
    token: string,
    handlers: CheckoutEventsHandlers,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const response = await this.fetchImpl(this.buildEventsUrl(token), {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
        signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`Checkout SSE failed with status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let eventName = 'message';
      let dataLines: string[] = [];

      const flush = () => {
        if (dataLines.length === 0) {
          eventName = 'message';
          return;
        }
        const raw = dataLines.join('\n');
        dataLines = [];
        const name = eventName;
        eventName = 'message';
        try {
          const parsed = JSON.parse(raw) as CheckoutStreamEvent;
          handlers.onEvent?.(parsed);
        } catch {
          handlers.onEvent?.({
            event: name,
            paymentId: token,
            status: name,
            at: new Date().toISOString(),
            data: raw,
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          flush();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n/);
        buffer = parts.pop() ?? '';
        for (const line of parts) {
          if (line === '') {
            flush();
            continue;
          }
          if (line.startsWith(':')) {
            handlers.onComment?.(line.slice(1).trim());
            continue;
          }
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
            continue;
          }
          if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      handlers.onError?.(error);
      throw error;
    }
  }
}
