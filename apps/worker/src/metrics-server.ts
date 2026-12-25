import { createServer, type Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { liveness, metrics } from '@satoshiflow/observability';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export interface WorkerMetricsServerOptions {
  scrapeToken?: string | undefined;
  requireTokenInProduction?: boolean;
}

/**
 * Worker-process Prometheus scrape endpoint.
 * API `/metrics` cannot see this process-local registry.
 */
export function startWorkerMetricsServer(
  port: number,
  options: WorkerMetricsServerOptions = {},
): Server {
  const server = createServer((req, res) => {
    const url = req.url?.split('?')[0] ?? '';
    if (url === '/healthz' || url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(liveness('satoshiflow-worker')));
      return;
    }
    if (url === '/metrics') {
      const requiredToken = options.scrapeToken;
      if (requiredToken) {
        const header = req.headers.authorization;
        const presented =
          typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!safeEqual(presented, requiredToken)) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Metrics scrape token required' } }));
          return;
        }
      } else if (options.requireTokenInProduction) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Metrics scrape token required' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
      res.end(metrics.renderPrometheus());
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(port);
  return server;
}
