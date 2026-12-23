import { createServer, type Server } from 'node:http';
import { liveness, metrics } from '@satoshiflow/observability';

/**
 * Worker-process Prometheus scrape endpoint.
 * API `/metrics` cannot see this process-local registry.
 */
export function startWorkerMetricsServer(port: number): Server {
  const server = createServer((req, res) => {
    const url = req.url?.split('?')[0] ?? '';
    if (url === '/healthz' || url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(liveness('satoshiflow-worker')));
      return;
    }
    if (url === '/metrics') {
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
