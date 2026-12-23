#!/usr/bin/env node
/**
 * Lightweight load/perf smoke for SatoshiFlow API.
 *
 * Usage:
 *   node scripts/perf/smoke-load.mjs
 *   API_BASE_URL=http://127.0.0.1:3000 CONCURRENCY=20 REQUESTS=200 node scripts/perf/smoke-load.mjs
 *
 * Baseline verification (document results in launch checklist):
 *   1. Start API: pnpm --filter @satoshiflow/api start:dev
 *   2. Run this script against /healthz then authenticated /v1/payments list
 *   3. Expect: error rate 0%, p95 /healthz < 50ms locally, /metrics scrapeable
 */

const BASE = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 10);
const REQUESTS = Number(process.env.REQUESTS ?? 100);
const PATH = process.env.SMOKE_PATH ?? '/healthz';

async function one(url) {
  const started = performance.now();
  try {
    const res = await fetch(url, {
      headers: { 'x-request-id': `perf_${Math.random().toString(36).slice(2, 10)}` },
    });
    const ms = performance.now() - started;
    return { ok: res.ok, status: res.status, ms };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  const url = `${BASE.replace(/\/$/, '')}${PATH.startsWith('/') ? PATH : `/${PATH}`}`;
  console.log(`SatoshiFlow perf smoke → ${url}`);
  console.log(`concurrency=${CONCURRENCY} requests=${REQUESTS}`);

  const results = [];
  let inFlight = 0;
  let launched = 0;

  await new Promise((resolve) => {
    const launch = () => {
      while (inFlight < CONCURRENCY && launched < REQUESTS) {
        inFlight += 1;
        launched += 1;
        one(url).then((r) => {
          results.push(r);
          inFlight -= 1;
          if (results.length >= REQUESTS) {
            resolve(undefined);
          } else {
            launch();
          }
        });
      }
    };
    launch();
  });

  const ok = results.filter((r) => r.ok).length;
  const durations = results.map((r) => r.ms).sort((a, b) => a - b);
  const errors = results.filter((r) => !r.ok);

  const summary = {
    total: results.length,
    ok,
    errorRate: `${(((results.length - ok) / results.length) * 100).toFixed(2)}%`,
    p50_ms: Number(percentile(durations, 50).toFixed(2)),
    p95_ms: Number(percentile(durations, 95).toFixed(2)),
    p99_ms: Number(percentile(durations, 99).toFixed(2)),
    max_ms: Number((durations[durations.length - 1] ?? 0).toFixed(2)),
    sampleErrors: errors.slice(0, 3).map((e) => ({
      status: e.status,
      error: e.error,
    })),
  };

  console.log(JSON.stringify(summary, null, 2));

  // Soft gate for local smoke: allow connection refused when API is down (exit 2),
  // fail hard on high error rate when some requests succeeded.
  if (ok === 0) {
    console.error('All requests failed — is the API running?');
    process.exit(2);
  }
  if (ok / results.length < 0.95) {
    console.error('Error rate above 5%');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
