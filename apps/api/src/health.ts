/**
 * Typed health helpers for the upcoming Fastify API.
 * The prototype entrypoint remains `server.js` until the Phase 1 API cutover lands.
 */

export interface HealthStatus {
  status: 'ok';
  service: 'satoshiflow-api';
}

export function getHealthStatus(): HealthStatus {
  return { status: 'ok', service: 'satoshiflow-api' };
}
