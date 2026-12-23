import { describe, expect, it, beforeEach } from 'vitest';
import { MetricsRegistry } from './metrics.js';

describe('@satoshiflow/observability metrics', () => {
  let registry: MetricsRegistry;

  beforeEach(() => {
    registry = new MetricsRegistry();
  });

  it('renders HTTP request histogram and counters', () => {
    registry.recordHttpRequest('GET', '/healthz', 200, 0.012);
    registry.recordHttpRequest('POST', '/v1/payments', 201, 0.08);
    const text = registry.renderPrometheus();
    expect(text).toContain('satoshiflow_http_requests_total');
    expect(text).toContain('satoshiflow_http_request_duration_seconds');
    expect(text).toContain('route="/healthz"');
    expect(text).toContain('status_code="201"');
    // 0.012s lands in le=0.025; cumulative buckets must not exceed count.
    const healthBuckets = text
      .split('\n')
      .filter((line) => line.includes('route="/healthz"') && line.includes('_bucket{'));
    const le025 = healthBuckets.find((line) => line.includes('le="0.025"'));
    const count = text
      .split('\n')
      .find((line) => line.includes('_count{') && line.includes('route="/healthz"'));
    expect(le025).toMatch(/ 1$/);
    expect(count).toMatch(/ 1$/);
  });

  it('keeps comma-bearing label values intact', () => {
    registry.incCounter('custom_total', 'custom', { note: 'a,b' });
    expect(registry.renderPrometheus()).toContain('note="a,b"');
  });

  it('tracks payment, fee, webhook, outbox, and reconciliation series', () => {
    registry.recordPaymentIntent('created', 'ONCHAIN');
    registry.recordPaymentIntent('confirmed', 'LIGHTNING');
    registry.recordPaymentIntent('expired', 'AUTO');
    registry.recordFeeObligation('accrued');
    registry.recordFeeObligation('settled');
    registry.recordWebhookDelivery('succeeded');
    registry.recordWebhookDelivery('failed');
    registry.recordWebhookDelivery('dlq');
    registry.setOutboxLag(7);
    registry.recordReconciliationMismatch('onchain_vout');

    const text = registry.renderPrometheus();
    expect(text).toMatch(/payment_intents_total\{event="created",rail="ONCHAIN"\} 1/);
    expect(text).toMatch(/fee_obligations_total\{action="accrued"\} 1/);
    expect(text).toMatch(/webhook_deliveries_total\{outcome="dlq"\} 1/);
    expect(text).toMatch(/outbox_lag 7/);
    expect(text).toMatch(/reconciliation_mismatches_total\{kind="onchain_vout"\} 1/);
  });
});
