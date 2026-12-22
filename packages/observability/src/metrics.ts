/**
 * Lightweight Prometheus text exposition (no prom-client dependency).
 * Shared by apps/api and apps/worker.
 */

export type PaymentRailLabel = 'ONCHAIN' | 'LIGHTNING' | 'AUTO';
export type FeeObligationAction = 'accrued' | 'settled';
export type WebhookDeliveryOutcome = 'succeeded' | 'failed' | 'dlq';

interface Counter {
  name: string;
  help: string;
  labelNames: string[];
  values: Map<string, number>;
}

interface Histogram {
  name: string;
  help: string;
  labelNames: string[];
  buckets: number[];
  observations: Map<string, { counts: number[]; sum: number; count: number }>;
}

interface Gauge {
  name: string;
  help: string;
  labelNames: string[];
  values: Map<string, number>;
}

function labelKey(labels: Record<string, string>): string {
  const keys = Object.keys(labels).sort();
  return keys.map((k) => `${k}=${labels[k] ?? ''}`).join(',');
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels: Record<string, string>): string {
  const keys = Object.keys(labels);
  if (keys.length === 0) return '';
  return `{${keys
    .sort()
    .map((k) => `${k}="${escapeLabel(labels[k] ?? '')}"`)
    .join(',')}}`;
}

const DEFAULT_HTTP_BUCKETS_SECONDS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];

export class MetricsRegistry {
  private readonly counters = new Map<string, Counter>();
  private readonly histograms = new Map<string, Histogram>();
  private readonly gauges = new Map<string, Gauge>();

  constructor(private readonly prefix = 'satoshiflow_') {}

  private counter(name: string, help: string, labelNames: string[] = []): Counter {
    const full = `${this.prefix}${name}`;
    let c = this.counters.get(full);
    if (!c) {
      c = { name: full, help, labelNames, values: new Map() };
      this.counters.set(full, c);
    }
    return c;
  }

  private histogram(
    name: string,
    help: string,
    labelNames: string[] = [],
    buckets: number[] = DEFAULT_HTTP_BUCKETS_SECONDS,
  ): Histogram {
    const full = `${this.prefix}${name}`;
    let h = this.histograms.get(full);
    if (!h) {
      h = { name: full, help, labelNames, buckets, observations: new Map() };
      this.histograms.set(full, h);
    }
    return h;
  }

  private gauge(name: string, help: string, labelNames: string[] = []): Gauge {
    const full = `${this.prefix}${name}`;
    let g = this.gauges.get(full);
    if (!g) {
      g = { name: full, help, labelNames, values: new Map() };
      this.gauges.set(full, g);
    }
    return g;
  }

  incCounter(name: string, help: string, labels: Record<string, string> = {}, by = 1): void {
    const c = this.counter(name, help, Object.keys(labels));
    const key = labelKey(labels);
    c.values.set(key, (c.values.get(key) ?? 0) + by);
  }

  observeHistogram(
    name: string,
    help: string,
    labels: Record<string, string>,
    value: number,
    buckets: number[] = DEFAULT_HTTP_BUCKETS_SECONDS,
  ): void {
    const h = this.histogram(name, help, Object.keys(labels), buckets);
    const key = labelKey(labels);
    let obs = h.observations.get(key);
    if (!obs) {
      obs = { counts: h.buckets.map(() => 0), sum: 0, count: 0 };
      h.observations.set(key, obs);
    }
    obs.sum += value;
    obs.count += 1;
    for (let i = 0; i < h.buckets.length; i++) {
      if (value <= h.buckets[i]!) {
        obs.counts[i] = (obs.counts[i] ?? 0) + 1;
      }
    }
  }

  setGauge(name: string, help: string, labels: Record<string, string>, value: number): void {
    const g = this.gauge(name, help, Object.keys(labels));
    g.values.set(labelKey(labels), value);
  }

  /** HTTP request duration (seconds) + count via histogram. */
  recordHttpRequest(method: string, route: string, statusCode: number, durationSeconds: number): void {
    const labels = {
      method: method.toUpperCase(),
      route,
      status_code: String(statusCode),
    };
    this.observeHistogram(
      'http_request_duration_seconds',
      'HTTP request duration in seconds',
      labels,
      durationSeconds,
    );
    this.incCounter('http_requests_total', 'Total HTTP requests', labels);
  }

  recordPaymentIntent(event: 'created' | 'confirmed' | 'expired', rail: PaymentRailLabel): void {
    this.incCounter(
      'payment_intents_total',
      'Payment intents by lifecycle event and rail',
      { event, rail },
    );
  }

  recordFeeObligation(action: FeeObligationAction): void {
    this.incCounter(
      'fee_obligations_total',
      'Fee obligations accrued or settled',
      { action },
    );
  }

  recordWebhookDelivery(outcome: WebhookDeliveryOutcome): void {
    this.incCounter(
      'webhook_deliveries_total',
      'Webhook deliveries by outcome',
      { outcome },
    );
  }

  setOutboxLag(pendingCount: number): void {
    this.setGauge(
      'outbox_lag',
      'Pending outbox / webhook delivery backlog',
      {},
      pendingCount,
    );
  }

  recordReconciliationMismatch(kind: string): void {
    this.incCounter(
      'reconciliation_mismatches_total',
      'Reconciliation mismatches detected',
      { kind },
    );
  }

  reset(): void {
    for (const c of this.counters.values()) c.values.clear();
    for (const h of this.histograms.values()) h.observations.clear();
    for (const g of this.gauges.values()) g.values.clear();
  }

  /** Prometheus text exposition format. */
  renderPrometheus(): string {
    const lines: string[] = [];

    for (const c of this.counters.values()) {
      lines.push(`# HELP ${c.name} ${c.help}`);
      lines.push(`# TYPE ${c.name} counter`);
      if (c.values.size === 0) {
        lines.push(`${c.name} 0`);
      } else {
        for (const [key, value] of c.values) {
          const labels = Object.fromEntries(
            key.length === 0
              ? []
              : key.split(',').map((pair) => {
                  const idx = pair.indexOf('=');
                  return [pair.slice(0, idx), pair.slice(idx + 1)] as [string, string];
                }),
          );
          lines.push(`${c.name}${formatLabels(labels)} ${value}`);
        }
      }
    }

    for (const h of this.histograms.values()) {
      lines.push(`# HELP ${h.name} ${h.help}`);
      lines.push(`# TYPE ${h.name} histogram`);
      for (const [key, obs] of h.observations) {
        const baseLabels = Object.fromEntries(
          key.length === 0
            ? []
            : key.split(',').map((pair) => {
                const idx = pair.indexOf('=');
                return [pair.slice(0, idx), pair.slice(idx + 1)] as [string, string];
              }),
        );
        let cumulative = 0;
        for (let i = 0; i < h.buckets.length; i++) {
          cumulative += obs.counts[i] ?? 0;
          lines.push(
            `${h.name}_bucket${formatLabels({ ...baseLabels, le: String(h.buckets[i]) })} ${cumulative}`,
          );
        }
        lines.push(
          `${h.name}_bucket${formatLabels({ ...baseLabels, le: '+Inf' })} ${obs.count}`,
        );
        lines.push(`${h.name}_sum${formatLabels(baseLabels)} ${obs.sum}`);
        lines.push(`${h.name}_count${formatLabels(baseLabels)} ${obs.count}`);
      }
    }

    for (const g of this.gauges.values()) {
      lines.push(`# HELP ${g.name} ${g.help}`);
      lines.push(`# TYPE ${g.name} gauge`);
      if (g.values.size === 0) {
        lines.push(`${g.name} 0`);
      } else {
        for (const [key, value] of g.values) {
          const labels = Object.fromEntries(
            key.length === 0
              ? []
              : key.split(',').map((pair) => {
                  const idx = pair.indexOf('=');
                  return [pair.slice(0, idx), pair.slice(idx + 1)] as [string, string];
                }),
          );
          lines.push(`${g.name}${formatLabels(labels)} ${value}`);
        }
      }
    }

    return `${lines.join('\n')}\n`;
  }
}

/** Process-wide registry (API + worker share the same metric names). */
export const metrics = new MetricsRegistry();
