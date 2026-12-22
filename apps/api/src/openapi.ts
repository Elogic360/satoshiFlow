export function buildOpenApiDocument(): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SatoshiFlow API',
      version: '0.3.0',
      description:
        'Non-custodial Bitcoin + Lightning merchant acceptance API. Amounts: fiat as decimal strings; sats as integer strings.',
    },
    servers: [{ url: '/' }],
    paths: {
      '/health/live': {
        get: {
          summary: 'Liveness probe',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/health/ready': {
        get: {
          summary: 'Readiness probe',
          responses: { '200': { description: 'Ready' }, '503': { description: 'Not ready' } },
        },
      },
      '/v1/merchants/register': {
        post: {
          summary: 'Register merchant + owner',
          responses: { '201': { description: 'Created' } },
        },
      },
      '/v1/auth/login': {
        post: {
          summary: 'Login',
          responses: { '200': { description: 'Tokens' } },
        },
      },
      '/v1/payments': {
        post: {
          summary: 'Create payment intent',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'Authorization',
              in: 'header',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '201': { description: 'Created' },
            '409': { description: 'Idempotency conflict' },
          },
        },
        get: {
          summary: 'List payments (merchant-isolated)',
          responses: { '200': { description: 'Paginated list' } },
        },
      },
      '/v1/payments/{id}': {
        get: {
          summary: 'Get payment',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Payment' }, '404': { description: 'Not found' } },
        },
      },
      '/v1/payments/{id}/cancel': {
        post: {
          summary: 'Cancel payment (legal transitions only)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Cancelled' },
            '409': { description: 'Illegal state transition' },
          },
        },
      },
      '/v1/payments/{id}/bitcoin/pay-to-many': {
        get: {
          summary:
            'Export Electrum/Sparrow Pay-to-Many + Bitcoin Core outputs (never claims BIP21 splits; no BIP70)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Pay-to-Many export' } },
        },
      },
      '/v1/payments/{id}/bitcoin/verify-psbt': {
        post: {
          summary:
            'Verify customer-signed BIP174 PSBT outputs (merchant + fee) then broadcast via bitcoind',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Verification result (+ txid when broadcast)' },
            '400': { description: 'PSBT outputs do not match plan' },
          },
        },
      },
      '/v1/payments/{id}/confirm': {
        post: {
          summary: 'Simulation confirm — DISABLED outside lab',
          responses: { '403': { description: 'Simulation disabled' } },
        },
      },
      '/v1/api-keys': {
        post: { summary: 'Create scoped API key', responses: { '201': { description: 'Created' } } },
        get: { summary: 'List API keys', responses: { '200': { description: 'List' } } },
      },
      '/v1/wallets/onchain': {
        put: {
          summary: 'Upsert watch-only on-chain descriptor (rejects xprv/seeds)',
          responses: { '200': { description: 'Saved' }, '400': { description: 'Private key rejected' } },
        },
      },
      '/v1/wallets/lightning': {
        put: {
          summary: 'Upsert scoped Lightning credentials (AES-256-GCM at rest)',
          responses: { '200': { description: 'Saved' }, '400': { description: 'Over-scoped rejected' } },
        },
      },
      '/v1/webhooks': {
        post: { summary: 'Create webhook endpoint', responses: { '201': { description: 'Created' } } },
        get: { summary: 'List webhook endpoints', responses: { '200': { description: 'List' } } },
      },
      '/v1/ledger/entries': {
        get: {
          summary: 'Read-only merchant ledger view',
          responses: { '200': { description: 'Paginated ledger entries' } },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'JWT access token or sf_test_/sf_live_ API key',
        },
      },
    },
  };
}
