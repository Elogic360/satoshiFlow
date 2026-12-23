import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { checkoutEventsUrl, fetchPublicCheckout } from '../api/publicClient.js';

export const CHECKOUT_REFETCH_EVENTS: ReadonlySet<string> = new Set([
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PAID',
  'FEE_PENDING',
  'UNDERPAID',
  'OVERPAID',
  'EXPIRED',
  'PARTIALLY_PAID',
]);

export type SseConnectionState = 'connecting' | 'live' | 'reconnecting' | 'closed';

export interface UseCheckoutSessionResult {
  checkout: PublicCheckoutView | null;
  loading: boolean;
  error: string | null;
  connectionState: SseConnectionState;
  lastEventAt: string | null;
  refetch: () => Promise<void>;
}

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

export function useCheckoutSession(token: string | null): UseCheckoutSessionResult {
  const [checkout, setCheckout] = useState<PublicCheckoutView | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<SseConnectionState>(
    token ? 'connecting' : 'closed',
  );
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const backoffRef = useRef(INITIAL_BACKOFF_MS);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const refetch = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const next = await fetchPublicCheckout(token);
      if (mountedRef.current) {
        setCheckout(next);
        setError(null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load checkout');
      }
    }
  }, [token]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setConnectionState('closed');
      return undefined;
    }

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      await refetch();
      if (!cancelled) {
        setLoading(false);
      }
    };

    void load();

    const teardownSource = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };

    const onSsePayload = (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as { event?: string; at?: string };
        const eventName = typeof parsed.event === 'string' ? parsed.event : '';
        if (typeof parsed.at === 'string') {
          setLastEventAt(parsed.at);
        }
        if (CHECKOUT_REFETCH_EVENTS.has(eventName)) {
          void refetch();
        }
      } catch {
        // ignore malformed SSE payloads
      }
    };

    const attach = () => {
      teardownSource();
      setConnectionState(backoffRef.current > INITIAL_BACKOFF_MS ? 'reconnecting' : 'connecting');

      const es = new EventSource(checkoutEventsUrl(token));
      eventSourceRef.current = es;

      const handler = (event: MessageEvent<string>) => {
        backoffRef.current = INITIAL_BACKOFF_MS;
        setConnectionState('live');
        onSsePayload(event.data);
      };

      for (const name of CHECKOUT_REFETCH_EVENTS) {
        es.addEventListener(name, handler as EventListener);
      }
      es.addEventListener('CONNECTED', () => {
        backoffRef.current = INITIAL_BACKOFF_MS;
        setConnectionState('live');
      });

      es.onerror = () => {
        es.close();
        eventSourceRef.current = null;
        if (cancelled) {
          return;
        }
        setConnectionState('reconnecting');
        const delay = backoffRef.current;
        backoffRef.current = Math.min(backoffRef.current * 2, MAX_BACKOFF_MS);
        reconnectTimerRef.current = setTimeout(() => {
          if (!cancelled) {
            attach();
          }
        }, delay);
      };
    };

    attach();

    return () => {
      cancelled = true;
      teardownSource();
      setConnectionState('closed');
    };
  }, [token, refetch]);

  return {
    checkout,
    loading,
    error,
    connectionState,
    lastEventAt,
    refetch,
  };
}