/**
 * OpenAPI 3.1 document for the live SatoshiFlow Fastify `/v1` surface.
 * Source of truth for `GET /v1/openapi.json` and `pnpm openapi:generate`.
 */

const PAYMENT_STATUSES = [
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'PAID',
  'ACCOUNTED',
  'UNDERPAID',
  'EXPIRED',
  'FAILED',
  'REPLACED',
] as const;

const FEE_MODES = ['CUSTOMER_PAYS', 'MERCHANT_PAYS'] as const;
const LIGHTNING_FEE_STRATEGIES = [
  'TWO_STEP_CUSTOMER',
  'CUSTOMER_DUAL_INVOICE',
  'MERCHANT_PAID_PERIODIC',
] as const;
const PAYMENT_RAILS = ['ONCHAIN', 'LIGHTNING', 'AUTO'] as const;
const WEBHOOK_EVENT_TYPES = [
  'payment.payment_ready',
  'payment.payment_detected',
  'payment.partially_paid',
  'payment.paid',
  'payment.accounted',
  'payment.expired',
  'payment.underpaid',
  'fee_obligation.created',
  'fee_obligation.paid',
  'mandate.created',
  'mandate.revoked',
  'mandate.budget_exceeded',
  'subscription.created',
  'subscription.renewed',
  'subscription.invoice_due',
  'subscription.past_due',
  'subscription.cancelled',
  'subscription.expired',
  'installment_plan.created',
  'installment_plan.payment_received',
  'installment_plan.overpaid',
  'installment_plan.completed',
  'installment_plan.expired',
  'installment_plan.cancelled',
] as const;

const BILLING_PLAN_KINDS = ['ONE_TIME', 'RECURRING', 'METERED', 'LAYAWAY'] as const;
const BILLING_INTERVALS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
const FX_POLICIES = [
  'FIXED_CRYPTO_TARGET',
  'FIAT_PEGGED_DYNAMIC',
  'STABLECOIN_1_TO_1',
] as const;
const MANDATE_STATUSES = ['ACTIVE', 'PAUSED', 'REVOKED', 'EXPIRED'] as const;
const MANDATE_PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
const SUBSCRIPTION_STATUSES = [
  'ACTIVE',
  'TRIALING',
  'PAST_DUE',
  'PAUSED',
  'CANCELLED',
  'EXPIRED',
] as const;
const INSTALLMENT_PLAN_STATUSES = [
  'OPEN',
  'PARTIALLY_PAID',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
] as const;
const API_KEY_SCOPES = [
  'payments:read',
  'payments:write',
  'webhooks:manage',
  'wallets:manage',
  'ledger:read',
] as const;
const MERCHANT_USER_ROLES = ['OWNER', 'ADMIN', 'FINANCE', 'DEVELOPER', 'VIEWER'] as const;
const OUTPUT_SCRIPT_TYPES = ['P2PKH', 'P2WPKH', 'P2WSH', 'P2TR'] as const;

function enumSchema(values: readonly string[]) {
  return { type: 'string', enum: [...values] };
}

const errorEnvelope = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: { type: 'object', additionalProperties: true },
        request_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
};

const idempotencyHeader = {
  name: 'Idempotency-Key',
  in: 'header',
  required: true,
  schema: {
    type: 'string',
    minLength: 1,
    maxLength: 255,
    pattern: '^[A-Za-z0-9._~-]+$',
  },
  description: 'Required on payment creates; URL-safe key for at-most-once create semantics.',
};

const bearerSecurity = [{ BearerAuth: [] }, { ApiKeyAuth: [] }];

export function buildOpenApiDocument(): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SatoshiFlow API',
      version: '0.6.0',
      description:
        'Non-custodial Bitcoin + Lightning merchant acceptance API (Phases 3–6). Fiat amounts are decimal strings; satoshi amounts are integer strings. Private keys, seeds, xprv, and admin macaroons are never accepted or returned.',
      contact: { name: 'SatoshiFlow' },
      license: { name: 'Proprietary' },
    },
    servers: [
      { url: 'http://localhost:3000', description: 'Local / lab' },
      { url: 'https://sandbox.api.satoshiflow.dev', description: 'Sandbox (sf_test_ keys)' },
      { url: 'https://api.satoshiflow.dev', description: 'Live (sf_live_ keys)' },
    ],
    tags: [
      { name: 'Health' },
      { name: 'Auth' },
      { name: 'API Keys' },
      { name: 'Wallets' },
      { name: 'Payments' },
      { name: 'Checkout' },
      { name: 'Fee Obligations' },
      { name: 'Micro Credits' },
      { name: 'Ledger' },
      { name: 'Webhooks' },
      { name: 'Reconciliation' },
      { name: 'Billing Plans' },
      { name: 'Mandates' },
      { name: 'Subscriptions' },
      { name: 'Installment Plans' },
      { name: 'OpenAPI' },
    ],
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          operationId: 'getHealth',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/HealthStatus' } },
              },
            },
          },
        },
      },
      '/health/live': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe (alias)',
          operationId: 'getHealthLive',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/HealthStatus' } },
              },
            },
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe',
          operationId: 'getHealthReady',
          security: [],
          responses: {
            '200': {
              description: 'Ready',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadyStatus' } },
              },
            },
            '503': {
              description: 'Not ready',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadyStatus' } },
              },
            },
          },
        },
      },
      '/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe (alias)',
          operationId: 'getReady',
          security: [],
          responses: {
            '200': { description: 'Ready' },
            '503': { description: 'Not ready' },
          },
        },
      },
      '/healthz': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          operationId: 'getHealthz',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/HealthStatus' } },
              },
            },
          },
        },
      },
      '/readyz': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe (Postgres, Redis, Bitcoin RPC)',
          operationId: 'getReadyz',
          security: [],
          responses: {
            '200': {
              description: 'Ready',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadyzStatus' } },
              },
            },
            '503': {
              description: 'Not ready',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadyzStatus' } },
              },
            },
          },
        },
      },
      '/metrics': {
        get: {
          tags: ['Health'],
          summary: 'Prometheus metrics (scrape token required in production)',
          operationId: 'getMetrics',
          security: [],
          responses: {
            '200': { description: 'Prometheus text exposition' },
            '401': { description: 'Missing or invalid scrape token' },
          },
        },
      },
      '/openapi.json': {
        get: {
          tags: ['OpenAPI'],
          summary: 'OpenAPI 3.1 document',
          operationId: 'getOpenApiRoot',
          security: [],
          responses: {
            '200': {
              description: 'OpenAPI document',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          },
        },
      },
      '/v1/openapi.json': {
        get: {
          tags: ['OpenAPI'],
          summary: 'OpenAPI 3.1 document',
          operationId: 'getOpenApiV1',
          security: [],
          responses: {
            '200': {
              description: 'OpenAPI document',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          },
        },
      },
      '/v1/merchants/register': {
        post: {
          tags: ['Auth'],
          summary: 'Register merchant + owner',
          operationId: 'registerMerchant',
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RegisterMerchantRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AuthSessionResponse' },
                },
              },
            },
            '400': {
              description: 'Validation error',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
            '409': {
              description: 'Conflict',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Login',
          operationId: 'login',
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } },
            },
          },
          responses: {
            '200': {
              description: 'Tokens',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AuthSessionResponse' },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Refresh access token',
          operationId: 'refreshToken',
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RefreshTokenRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'New tokens',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/TokenPair' } },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/users': {
        post: {
          tags: ['Auth'],
          summary: 'Invite user (OWNER/ADMIN)',
          operationId: 'inviteUser',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/InviteUserRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/UserPublic' } },
              },
            },
            '403': {
              description: 'Forbidden',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/api-keys': {
        post: {
          tags: ['API Keys'],
          summary: 'Create scoped API key',
          operationId: 'createApiKey',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateApiKeyRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created (secret returned once)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiKeyCreated' },
                },
              },
            },
          },
        },
        get: {
          tags: ['API Keys'],
          summary: 'List API keys',
          operationId: 'listApiKeys',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'List',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ApiKeyPublic' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/api-keys/{id}': {
        delete: {
          tags: ['API Keys'],
          summary: 'Revoke API key',
          operationId: 'revokeApiKey',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Revoked key',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ApiKeyPublic' } },
              },
            },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/wallets': {
        get: {
          tags: ['Wallets'],
          summary: 'Get merchant wallet config',
          operationId: 'getWallets',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'Wallet config (no private material)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MerchantWalletConfig' },
                },
              },
            },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/wallets/onchain': {
        put: {
          tags: ['Wallets'],
          summary: 'Upsert watch-only on-chain descriptor',
          operationId: 'putOnchainWallet',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/OnchainWalletConfigRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Saved',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MerchantWalletConfig' },
                },
              },
            },
            '400': {
              description: 'Private key material rejected',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
        post: {
          tags: ['Wallets'],
          summary: 'Upsert watch-only on-chain descriptor (alias)',
          operationId: 'postOnchainWallet',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/OnchainWalletConfigRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Saved',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MerchantWalletConfig' },
                },
              },
            },
          },
        },
      },
      '/v1/wallets/lightning': {
        put: {
          tags: ['Wallets'],
          summary: 'Upsert scoped Lightning credentials',
          operationId: 'putLightningWallet',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/LightningWalletConfigRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Saved (credential encrypted at rest; never echoed)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MerchantWalletConfig' },
                },
              },
            },
            '400': {
              description: 'Over-scoped credential rejected',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
        post: {
          tags: ['Wallets'],
          summary: 'Upsert scoped Lightning credentials (alias)',
          operationId: 'postLightningWallet',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/LightningWalletConfigRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Saved',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MerchantWalletConfig' },
                },
              },
            },
          },
        },
      },
      '/v1/payments': {
        post: {
          tags: ['Payments'],
          summary: 'Create payment intent',
          operationId: 'createPayment',
          security: bearerSecurity,
          parameters: [idempotencyHeader],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreatePaymentRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PaymentResponse' },
                },
              },
            },
            '409': {
              description: 'Idempotency conflict',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
        get: {
          tags: ['Payments'],
          summary: 'List payments (merchant-isolated)',
          operationId: 'listPayments',
          security: bearerSecurity,
          parameters: [
            {
              name: 'cursor',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: enumSchema(PAYMENT_STATUSES),
            },
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ListPaymentsResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/payments/{id}': {
        get: {
          tags: ['Payments'],
          summary: 'Get payment',
          operationId: 'getPayment',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Payment',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PaymentResponse' },
                },
              },
            },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/payments/{id}/cancel': {
        post: {
          tags: ['Payments'],
          summary: 'Cancel payment (legal transitions only)',
          operationId: 'cancelPayment',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Cancelled',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CancelPaymentResponse' },
                },
              },
            },
            '409': {
              description: 'Illegal state transition',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/payments/{id}/bitcoin/pay-to-many': {
        get: {
          tags: ['Payments'],
          summary:
            'Export Electrum/Sparrow Pay-to-Many + Bitcoin Core outputs (never claims BIP21 splits; no BIP70)',
          operationId: 'getBitcoinPayToMany',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Pay-to-Many export',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/BitcoinPayToManyResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/payments/{id}/bitcoin/verify-psbt': {
        post: {
          tags: ['Payments', 'Checkout'],
          summary:
            'Verify customer-signed BIP174 PSBT outputs (merchant + fee) then broadcast via bitcoind. Public for hosted checkout (payment id token); optional Bearer for merchants.',
          operationId: 'verifyBitcoinPsbt',
          security: [],
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/VerifyPsbtRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Verification result (+ txid when broadcast)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/VerifyPsbtResponse' },
                },
              },
            },
            '400': {
              description: 'PSBT outputs do not match plan',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/payments/{id}/lightning': {
        get: {
          tags: ['Payments'],
          summary: 'Lightning invoices / dual-invoice presentation',
          operationId: 'getLightningPayment',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Lightning details',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/LightningPaymentDetails' },
                },
              },
            },
          },
        },
      },
      '/v1/payments/{id}/confirm': {
        post: {
          tags: ['Payments'],
          summary: 'Simulation confirm — DISABLED outside lab',
          operationId: 'confirmPaymentSimulation',
          security: [],
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '403': {
              description: 'Simulation disabled',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/checkout/{token}': {
        get: {
          tags: ['Checkout'],
          summary: 'Public hosted checkout view (no secrets)',
          operationId: 'getPublicCheckout',
          security: [],
          parameters: [
            {
              name: 'token',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              description: 'Checkout token (payment id)',
            },
          ],
          responses: {
            '200': {
              description: 'Public checkout',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PublicCheckoutView' },
                },
              },
            },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/checkout/{token}/events': {
        get: {
          tags: ['Checkout'],
          summary: 'SSE stream of verified checkout state updates',
          operationId: 'streamCheckoutEvents',
          security: [],
          parameters: [
            {
              name: 'token',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'text/event-stream with keepalive comments',
              content: {
                'text/event-stream': {
                  schema: { type: 'string' },
                },
              },
            },
          },
        },
      },
      '/v1/fee-obligations': {
        get: {
          tags: ['Fee Obligations'],
          summary: 'List merchant fee obligations (platform fee billing)',
          operationId: 'listFeeObligations',
          security: bearerSecurity,
          parameters: [
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Fee obligations',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/FeeObligationPublic' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/fee-obligations/{id}/settle-invoice': {
        post: {
          tags: ['Fee Obligations'],
          summary: 'Create BOLT11 settlement invoice on SatoshiFlow fee node',
          operationId: 'createFeeSettleInvoice',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SettleFeeObligationRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Fee invoice created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/SettleFeeObligationResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/microcredits/accounts': {
        get: {
          tags: ['Micro Credits'],
          summary: 'List merchant micro-credit accounts',
          operationId: 'listMicroCreditAccounts',
          security: bearerSecurity,
          parameters: [
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Micro-credit accounts',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/MicroCreditAccount' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Micro Credits'],
          summary: 'Create or retrieve a customer micro-credit account',
          operationId: 'createMicroCreditAccount',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateMicroCreditAccountRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Micro-credit account',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MicroCreditAccount' },
                },
              },
            },
          },
        },
      },
      '/v1/microcredits/accounts/{id}': {
        get: {
          tags: ['Micro Credits'],
          summary: 'Get micro-credit account balance and recent ledger entries',
          operationId: 'getMicroCreditAccount',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Micro-credit account with recent entries',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MicroCreditAccount' },
                },
              },
            },
          },
        },
      },
      '/v1/microcredits/accounts/{id}/topup': {
        post: {
          tags: ['Micro Credits'],
          summary:
            'Create a Lightning Payment Intent to top up prepaid balance (credits ONLY on PAID)',
          operationId: 'createMicroCreditTopup',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }, idempotencyHeader],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateMicroCreditTopupRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Top-up Payment Intent created (balance not yet credited)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MicroCreditTopupResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/microcredits/accounts/{id}/debit': {
        post: {
          tags: ['Micro Credits'],
          summary:
            'Atomically debit millisatoshi (HTTP 402 + WWW-Authenticate: L402 when insufficient)',
          operationId: 'debitMicroCredit',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }, idempotencyHeader],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/DebitMicroCreditRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Idempotent debit replay',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MicroCreditDebitResponse' },
                },
              },
            },
            '201': {
              description: 'Debit applied',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/MicroCreditDebitResponse' },
                },
              },
            },
            '402': {
              description: 'Insufficient balance — L402 challenge',
              headers: {
                'WWW-Authenticate': {
                  schema: { type: 'string' },
                  description: 'L402 challenge with top-up guidance',
                },
              },
              content: {
                'application/json': { schema: errorEnvelope },
              },
            },
          },
        },
      },
      '/v1/plans': {
        post: {
          tags: ['Billing Plans'],
          summary: 'Create a billing plan template',
          operationId: 'createBillingPlan',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateBillingPlanRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Billing plan created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/BillingPlan' },
                },
              },
            },
          },
        },
        get: {
          tags: ['Billing Plans'],
          summary: 'List billing plans',
          operationId: 'listBillingPlans',
          security: bearerSecurity,
          parameters: [
            {
              name: 'active',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['true', 'false', '1', '0'] },
              description: 'When true/1, return only active plans.',
            },
          ],
          responses: {
            '200': {
              description: 'Billing plans',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/BillingPlan' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/plans/{id}': {
        get: {
          tags: ['Billing Plans'],
          summary: 'Get billing plan',
          operationId: 'getBillingPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Billing plan',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/BillingPlan' },
                },
              },
            },
          },
        },
        patch: {
          tags: ['Billing Plans'],
          summary: 'Update billing plan',
          operationId: 'updateBillingPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdateBillingPlanRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated billing plan',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/BillingPlan' },
                },
              },
            },
          },
        },
        delete: {
          tags: ['Billing Plans'],
          summary: 'Deactivate billing plan (soft delete)',
          operationId: 'deleteBillingPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '204': { description: 'Deactivated' },
          },
        },
      },
      '/v1/mandates': {
        post: {
          tags: ['Mandates'],
          summary:
            'Create NWC spending mandate (URI accepted once; stored as vault ref — never returned)',
          operationId: 'createMandate',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateMandateRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Mandate created (no secret material in response)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Mandate' },
                },
              },
            },
          },
        },
        get: {
          tags: ['Mandates'],
          summary: 'List NWC spending mandates (public fields only)',
          operationId: 'listMandates',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'Mandates for the authenticated merchant',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/Mandate' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/mandates/{id}': {
        get: {
          tags: ['Mandates'],
          summary: 'Get mandate (public fields only)',
          operationId: 'getMandate',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Mandate',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Mandate' },
                },
              },
            },
          },
        },
      },
      '/v1/mandates/{id}/revoke': {
        post: {
          tags: ['Mandates'],
          summary: 'Revoke mandate permanently',
          operationId: 'revokeMandate',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Revoked mandate',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Mandate' },
                },
              },
            },
          },
        },
      },
      '/v1/mandates/{id}/pause': {
        post: {
          tags: ['Mandates'],
          summary: 'Pause mandate spending',
          operationId: 'pauseMandate',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Paused mandate',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Mandate' },
                },
              },
            },
          },
        },
      },
      '/v1/mandates/{id}/resume': {
        post: {
          tags: ['Mandates'],
          summary: 'Resume paused mandate',
          operationId: 'resumeMandate',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Active mandate',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Mandate' },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Create subscription',
          operationId: 'createSubscription',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateSubscriptionRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Subscription created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Subscription' },
                },
              },
            },
          },
        },
        get: {
          tags: ['Subscriptions'],
          summary: 'List subscriptions',
          operationId: 'listSubscriptions',
          security: bearerSecurity,
          parameters: [
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: enumSchema(SUBSCRIPTION_STATUSES),
            },
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Subscriptions',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/Subscription' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions/{id}': {
        get: {
          tags: ['Subscriptions'],
          summary: 'Get subscription',
          operationId: 'getSubscription',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Subscription',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Subscription' },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions/{id}/pause': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Pause subscription billing',
          operationId: 'pauseSubscription',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Paused subscription',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Subscription' },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions/{id}/resume': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Resume subscription billing',
          operationId: 'resumeSubscription',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Active subscription',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Subscription' },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions/{id}/cancel': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Cancel subscription',
          operationId: 'cancelSubscription',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Cancelled subscription',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Subscription' },
                },
              },
            },
          },
        },
      },
      '/v1/subscriptions/{id}/renew': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Trigger or preview subscription renewal (NWC attempt + invoice fallback)',
          operationId: 'renewSubscription',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }, idempotencyHeader],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RenewSubscriptionRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Renewal preview',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/RenewSubscriptionResponse' },
                },
              },
            },
            '201': {
              description: 'Renewal cycle created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/RenewSubscriptionResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans': {
        post: {
          tags: ['Installment Plans'],
          summary: 'Create layaway / accumulating installment plan',
          operationId: 'createInstallmentPlan',
          security: bearerSecurity,
          parameters: [idempotencyHeader],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateInstallmentPlanRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Installment plan created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InstallmentPlan' },
                },
              },
            },
          },
        },
        get: {
          tags: ['Installment Plans'],
          summary: 'List installment plans',
          operationId: 'listInstallmentPlans',
          security: bearerSecurity,
          parameters: [
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: enumSchema(INSTALLMENT_PLAN_STATUSES),
            },
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Installment plans',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/InstallmentPlan' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans/{id}': {
        get: {
          tags: ['Installment Plans'],
          summary: 'Get installment plan with payment history',
          operationId: 'getInstallmentPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Installment plan',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InstallmentPlan' },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans/{id}/payments': {
        post: {
          tags: ['Installment Plans'],
          summary: 'Create next partial payment intent (arbitrary amount)',
          operationId: 'createInstallmentPlanPayment',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }, idempotencyHeader],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateInstallmentPaymentRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Partial payment intent created',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/CreateInstallmentPartialPaymentResponse',
                  },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans/{id}/settle': {
        post: {
          tags: ['Installment Plans'],
          summary: 'Record verified settlement for a partial payment',
          operationId: 'settleInstallmentPlanPayment',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RecordInstallmentSettlementRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Installment plan after settlement',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InstallmentPlan' },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans/{id}/cancel': {
        post: {
          tags: ['Installment Plans'],
          summary: 'Cancel installment plan',
          operationId: 'cancelInstallmentPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Cancelled plan',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InstallmentPlan' },
                },
              },
            },
          },
        },
      },
      '/v1/installment-plans/{id}/expire': {
        post: {
          tags: ['Installment Plans'],
          summary: 'Expire installment plan',
          operationId: 'expireInstallmentPlan',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Expired plan',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InstallmentPlan' },
                },
              },
            },
          },
        },
      },
      '/v1/ledger/entries': {
        get: {
          tags: ['Ledger'],
          summary: 'Read-only merchant ledger view',
          operationId: 'listLedgerEntries',
          security: bearerSecurity,
          parameters: [
            {
              name: 'cursor',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated ledger entries',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ListLedgerEntriesResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/webhooks': {
        post: {
          tags: ['Webhooks'],
          summary: 'Create webhook endpoint',
          operationId: 'createWebhook',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateWebhookEndpointRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created (secret returned once)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/WebhookEndpointCreated' },
                },
              },
            },
          },
        },
        get: {
          tags: ['Webhooks'],
          summary: 'List webhook endpoints',
          operationId: 'listWebhooks',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'List (secrets omitted)',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/WebhookEndpointPublic' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/webhooks/endpoints': {
        post: {
          tags: ['Webhooks'],
          summary: 'Create webhook endpoint (contract alias)',
          operationId: 'createWebhookEndpointAlias',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateWebhookEndpointRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/WebhookEndpointCreated' },
                },
              },
            },
          },
        },
      },
      '/v1/webhooks/{id}': {
        patch: {
          tags: ['Webhooks'],
          summary: 'Update webhook endpoint',
          operationId: 'updateWebhook',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdateWebhookEndpointRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/WebhookEndpointPublic' },
                },
              },
            },
          },
        },
        delete: {
          tags: ['Webhooks'],
          summary: 'Delete webhook endpoint',
          operationId: 'deleteWebhook',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '204': { description: 'Deleted' },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/v1/webhooks/deliveries': {
        get: {
          tags: ['Webhooks'],
          summary: 'List webhook delivery attempts for the merchant',
          operationId: 'listWebhookDeliveries',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'Delivery log',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/WebhookDeliveryPublic' },
                      },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
      '/v1/webhooks/deliveries/{id}/replay': {
        post: {
          tags: ['Webhooks'],
          summary: 'Replay a webhook delivery',
          operationId: 'replayWebhookDelivery',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Delivery re-queued',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/WebhookDeliveryReplayResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/reconciliation/by-api-key': {
        get: {
          tags: ['Reconciliation'],
          summary: 'Per-business reconciliation totals grouped by API key',
          operationId: 'getReconciliationByApiKey',
          security: bearerSecurity,
          parameters: [
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Per-key and all-businesses settlement totals',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ReconciliationByApiKeyResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/reconciliation/runs': {
        get: {
          tags: ['Reconciliation'],
          summary: 'List reconciliation runs for the authenticated merchant',
          operationId: 'listReconciliationRuns',
          security: bearerSecurity,
          parameters: [
            {
              name: 'apiKeyId',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Reconciliation runs',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ReconciliationRunResponse' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Reconciliation'],
          summary: 'Create reconciliation run (OWNER|ADMIN|FINANCE or ledger:read key)',
          operationId: 'createReconciliationRun',
          security: bearerSecurity,
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateReconciliationRunRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Run created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ReconciliationRunResponse' },
                },
              },
            },
          },
        },
      },
      '/v1/reconciliation/runs/{id}': {
        get: {
          tags: ['Reconciliation'],
          summary: 'Get reconciliation run',
          operationId: 'getReconciliationRun',
          security: bearerSecurity,
          parameters: [{ $ref: '#/components/parameters/ResourceId' }],
          responses: {
            '200': {
              description: 'Run + discrepancies',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ReconciliationRunResponse' },
                },
              },
            },
            '404': {
              description: 'Not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'JWT access token from /v1/auth/login or /v1/merchants/register. Prefer API keys for server-to-server.',
        },
        ApiKeyAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'sf_test_|sf_live_',
          description:
            'Merchant API key as Bearer token. Sandbox keys use prefix sf_test_; live keys use sf_live_. Keys are hashed at rest.',
        },
      },
      parameters: {
        ResourceId: {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', minLength: 1 },
        },
      },
      schemas: {
        ErrorEnvelope: errorEnvelope,
        HealthStatus: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            service: { type: 'string' },
            version: { type: 'string' },
          },
          additionalProperties: true,
        },
        ReadyStatus: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            checks: {
              type: 'object',
              additionalProperties: { type: 'boolean' },
            },
          },
          additionalProperties: true,
        },
        ReadyzStatus: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            service: { type: 'string' },
            checks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  status: { type: 'string' },
                  latency_ms: { type: 'number' },
                  detail: { type: 'string' },
                },
              },
            },
          },
          additionalProperties: true,
        },
        RegisterMerchantRequest: {
          type: 'object',
          required: ['merchantName', 'merchantSlug', 'email', 'password'],
          properties: {
            merchantName: { type: 'string', minLength: 2, maxLength: 120 },
            merchantSlug: {
              type: 'string',
              minLength: 2,
              maxLength: 64,
              pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
            },
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 12, maxLength: 200 },
          },
          additionalProperties: false,
        },
        LoginRequest: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 1, maxLength: 200 },
          },
          additionalProperties: false,
        },
        RefreshTokenRequest: {
          type: 'object',
          required: ['refreshToken'],
          properties: {
            refreshToken: { type: 'string', minLength: 1 },
          },
          additionalProperties: false,
        },
        InviteUserRequest: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 12, maxLength: 200 },
            role: { ...enumSchema(MERCHANT_USER_ROLES), default: 'VIEWER' },
          },
          additionalProperties: false,
        },
        TokenPair: {
          type: 'object',
          properties: {
            accessToken: { type: 'string' },
            refreshToken: { type: 'string' },
            tokenType: { type: 'string' },
            expiresIn: { type: 'integer' },
          },
          additionalProperties: true,
        },
        MerchantPublic: {
          type: 'object',
          required: ['id', 'name', 'slug'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            slug: { type: 'string' },
          },
          additionalProperties: false,
        },
        UserPublic: {
          type: 'object',
          required: ['id', 'email', 'role'],
          properties: {
            id: { type: 'string' },
            email: { type: 'string' },
            role: enumSchema(MERCHANT_USER_ROLES),
          },
          additionalProperties: false,
        },
        AuthSessionResponse: {
          type: 'object',
          required: ['merchant', 'user', 'tokens'],
          properties: {
            merchant: { $ref: '#/components/schemas/MerchantPublic' },
            user: { $ref: '#/components/schemas/UserPublic' },
            tokens: { $ref: '#/components/schemas/TokenPair' },
          },
          additionalProperties: false,
        },
        CreateApiKeyRequest: {
          type: 'object',
          required: ['scopes'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 120, description: 'Alias for label' },
            label: { type: 'string', minLength: 1, maxLength: 120 },
            businessName: { type: 'string', minLength: 1, maxLength: 120 },
            scopes: {
              type: 'array',
              minItems: 1,
              items: enumSchema(API_KEY_SCOPES),
            },
            isLive: { type: 'boolean', default: false },
            expiresAt: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        ApiKeyPublic: {
          type: 'object',
          required: [
            'id',
            'prefix',
            'label',
            'businessName',
            'scopes',
            'isLive',
            'revokedAt',
            'lastUsedAt',
            'expiresAt',
            'createdAt',
          ],
          properties: {
            id: { type: 'string' },
            prefix: { type: 'string' },
            label: { type: ['string', 'null'] },
            businessName: { type: ['string', 'null'] },
            scopes: { type: 'array', items: enumSchema(API_KEY_SCOPES) },
            isLive: { type: 'boolean' },
            revokedAt: { type: ['string', 'null'], format: 'date-time' },
            lastUsedAt: { type: ['string', 'null'], format: 'date-time' },
            expiresAt: { type: ['string', 'null'], format: 'date-time' },
            createdAt: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        ApiKeyCreated: {
          allOf: [
            { $ref: '#/components/schemas/ApiKeyPublic' },
            {
              type: 'object',
              required: ['secret'],
              properties: {
                secret: {
                  type: 'string',
                  description: 'Returned once. Prefix sf_test_ (sandbox) or sf_live_ (live).',
                },
              },
            },
          ],
        },
        OnchainWalletConfigRequest: {
          type: 'object',
          required: ['descriptor'],
          properties: {
            descriptor: {
              type: 'string',
              minLength: 8,
              maxLength: 2000,
              description: 'Watch-only descriptor or xpub. xprv/seeds/WIF rejected.',
            },
            network: {
              type: 'string',
              enum: ['regtest', 'testnet', 'signet', 'mainnet'],
              default: 'regtest',
            },
            preferredScriptType: {
              ...enumSchema(OUTPUT_SCRIPT_TYPES),
              default: 'P2WPKH',
            },
          },
          additionalProperties: false,
        },
        LightningWalletConfigRequest: {
          type: 'object',
          required: ['nodePubkey', 'endpoint', 'credentialHex'],
          properties: {
            nodePubkey: {
              type: 'string',
              pattern: '^[0-9a-fA-F]{66}$',
            },
            endpoint: { type: 'string', format: 'uri' },
            tlsCertFingerprint: {
              type: 'string',
              pattern: '^[0-9a-fA-F]{64}$',
            },
            credentialHex: {
              type: 'string',
              minLength: 16,
              maxLength: 20000,
              description: 'Scoped macaroon/rune hex — never admin.macaroon',
            },
            credentialLabel: { type: 'string', minLength: 1, maxLength: 120 },
            implementation: { type: 'string', enum: ['LND', 'CLN'], default: 'LND' },
            allowedScopes: {
              type: 'array',
              minItems: 1,
              items: { type: 'string' },
            },
          },
          additionalProperties: false,
        },
        MerchantWalletConfig: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            merchantId: { type: 'string' },
            onchainDescriptor: { type: ['string', 'null'] },
            onchainNetwork: { type: ['string', 'null'] },
            preferredScriptType: {
              oneOf: [enumSchema(OUTPUT_SCRIPT_TYPES), { type: 'null' }],
            },
            derivationIndex: { type: 'integer', minimum: 0 },
            lightningNodePubkey: { type: ['string', 'null'] },
            lightningEndpoint: { type: ['string', 'null'] },
            lightningTlsCertFingerprint: { type: ['string', 'null'] },
            lightningImplementation: { type: ['string', 'null'] },
            hasLightningCredential: { type: 'boolean' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        CreatePaymentRequest: {
          type: 'object',
          properties: {
            amount: {
              type: 'string',
              pattern: '^\\d+(\\.\\d{1,8})?$',
              description: 'Fiat amount as decimal string (required if amountSats omitted)',
            },
            currency: { type: 'string', minLength: 3, maxLength: 8, default: 'USD' },
            storeId: { type: 'string', format: 'uuid' },
            amountSats: {
              type: 'string',
              pattern: '^\\d+$',
              description: 'Exact satoshi amount as integer string (skips FX)',
            },
            railPreference: { ...enumSchema(PAYMENT_RAILS), default: 'AUTO' },
            feeMode: { ...enumSchema(FEE_MODES), default: 'CUSTOMER_PAYS' },
            lightningFeeStrategy: {
              ...enumSchema(LIGHTNING_FEE_STRATEGIES),
              default: 'MERCHANT_PAID_PERIODIC',
            },
            externalOrderId: { type: 'string', minLength: 1, maxLength: 200 },
            metadata: { type: 'object', additionalProperties: true },
            walletSupportsMultiOutput: { type: 'boolean', default: true },
            apiKeyId: {
              type: 'string',
              minLength: 1,
              description: 'Dashboard JWT may attribute the payment to an owned API key',
            },
          },
          additionalProperties: false,
        },
        FeeDetails: {
          type: 'object',
          required: [
            'fee_sats',
            'merchant_sats',
            'total_sats',
            'fee_bps',
            'fee_mode',
            'quote_id',
            'quote_expires_at',
            'plan_kind',
            'fee_below_dust',
            'dust_threshold_sats',
          ],
          properties: {
            fee_sats: { type: 'string' },
            merchant_sats: { type: 'string' },
            total_sats: { type: 'string' },
            fee_bps: { type: 'integer' },
            fee_mode: enumSchema(FEE_MODES),
            quote_id: { type: ['string', 'null'] },
            quote_expires_at: { type: ['string', 'null'], format: 'date-time' },
            plan_kind: { type: 'string', enum: ['DUAL_OUTPUT', 'MERCHANT_PAID_PERIODIC'] },
            fee_below_dust: { type: 'boolean' },
            dust_threshold_sats: { type: ['string', 'null'] },
          },
          additionalProperties: false,
        },
        PaymentMethods: {
          type: 'object',
          required: ['onchain', 'lightning'],
          properties: {
            onchain: {
              oneOf: [
                {
                  type: 'object',
                  required: [
                    'mode',
                    'merchant_address',
                    'fee_address',
                    'merchant_sats',
                    'fee_sats',
                    'uri',
                    'fee_obligation_id',
                  ],
                  properties: {
                    mode: { type: 'string', enum: ['DUAL_OUTPUT', 'SINGLE_MERCHANT_URI'] },
                    merchant_address: { type: ['string', 'null'] },
                    fee_address: { type: ['string', 'null'] },
                    merchant_sats: { type: 'string' },
                    fee_sats: { type: 'string' },
                    uri: { type: ['string', 'null'] },
                    fee_obligation_id: { type: ['string', 'null'] },
                    txid: { type: ['string', 'null'] },
                    merchant_vout: { type: ['integer', 'null'] },
                    fee_vout: { type: ['integer', 'null'] },
                    confirmations: { type: 'integer' },
                    required_confirmations: { type: 'integer' },
                  },
                  additionalProperties: false,
                },
                { type: 'null' },
              ],
            },
            lightning: {
              oneOf: [
                {
                  type: 'object',
                  required: [
                    'mode',
                    'independent_invoices',
                    'customer_wallet_payments',
                    'fake_single_payment_split',
                    'merchant_invoice',
                    'merchant_payment_hash',
                    'merchant_node_pubkey',
                    'fee_invoice',
                    'fee_payment_hash',
                    'fee_node_pubkey',
                    'fee_obligation_id',
                  ],
                  properties: {
                    mode: {
                      type: 'string',
                      enum: ['MERCHANT_PAID_PERIODIC', 'CUSTOMER_DUAL_INVOICE'],
                    },
                    independent_invoices: { type: 'integer', enum: [1, 2] },
                    customer_wallet_payments: { type: 'integer', enum: [1, 2] },
                    fake_single_payment_split: { type: 'boolean', enum: [false] },
                    merchant_invoice: { type: ['string', 'null'] },
                    merchant_payment_hash: { type: ['string', 'null'] },
                    merchant_node_pubkey: { type: ['string', 'null'] },
                    fee_invoice: { type: ['string', 'null'] },
                    fee_payment_hash: { type: ['string', 'null'] },
                    fee_node_pubkey: { type: ['string', 'null'] },
                    fee_obligation_id: { type: ['string', 'null'] },
                  },
                  additionalProperties: false,
                },
                { type: 'null' },
              ],
            },
          },
          additionalProperties: false,
        },
        PaymentResponse: {
          type: 'object',
          required: [
            'id',
            'status',
            'rail',
            'fee_mode',
            'lightning_fee_strategy',
            'fee_details',
            'payment_methods',
            'checkout_url',
            'expires_at',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            status: enumSchema(PAYMENT_STATUSES),
            rail: enumSchema(PAYMENT_RAILS),
            fee_mode: enumSchema(FEE_MODES),
            lightning_fee_strategy: enumSchema(LIGHTNING_FEE_STRATEGIES),
            merchant_payment_status: { type: 'string' },
            fee_payment_status: { type: 'string' },
            settlement_status: enumSchema(PAYMENT_STATUSES),
            fee_details: { $ref: '#/components/schemas/FeeDetails' },
            payment_methods: { $ref: '#/components/schemas/PaymentMethods' },
            checkout_url: { type: ['string', 'null'], format: 'uri' },
            expires_at: { type: ['string', 'null'], format: 'date-time' },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        ListPaymentsResponse: {
          type: 'object',
          required: ['data', 'next_cursor'],
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/PaymentResponse' },
            },
            next_cursor: { type: ['string', 'null'] },
          },
          additionalProperties: false,
        },
        CancelPaymentResponse: {
          type: 'object',
          required: ['id', 'status', 'previous_status'],
          properties: {
            id: { type: 'string' },
            status: enumSchema(PAYMENT_STATUSES),
            previous_status: enumSchema(PAYMENT_STATUSES),
          },
          additionalProperties: false,
        },
        BitcoinPayToManyResponse: {
          type: 'object',
          required: [
            'payment_id',
            'plan_kind',
            'merchant_address',
            'merchant_sats',
            'fee_address',
            'fee_sats',
            'bip21_splits_outputs',
            'uses_bip70',
            'electrum_pay_to_many',
            'sparrow_csv',
            'bitcoin_core_outputs',
            'instructions',
          ],
          properties: {
            payment_id: { type: 'string' },
            plan_kind: { type: 'string' },
            merchant_address: { type: ['string', 'null'] },
            merchant_sats: { type: 'string' },
            fee_address: { type: ['string', 'null'] },
            fee_sats: { type: 'string' },
            bip21_splits_outputs: { type: 'boolean', enum: [false] },
            uses_bip70: { type: 'boolean', enum: [false] },
            electrum_pay_to_many: { type: 'object', additionalProperties: true },
            sparrow_csv: { type: 'string' },
            bitcoin_core_outputs: { type: 'object', additionalProperties: true },
            instructions: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: true,
        },
        VerifyPsbtRequest: {
          type: 'object',
          required: ['psbt'],
          properties: {
            psbt: { type: 'string', minLength: 1 },
            rawTxHex: { type: 'string', minLength: 1 },
          },
          additionalProperties: false,
        },
        VerifyPsbtResponse: {
          type: 'object',
          required: [
            'payment_id',
            'ok',
            'status',
            'message',
            'txid',
            'merchant_vout',
            'fee_vout',
            'merchant_sats',
            'fee_sats',
          ],
          properties: {
            payment_id: { type: 'string' },
            ok: { type: 'boolean' },
            status: { type: 'string' },
            message: { type: 'string' },
            txid: { type: ['string', 'null'] },
            merchant_vout: { type: ['integer', 'null'] },
            fee_vout: { type: ['integer', 'null'] },
            merchant_sats: { type: 'string' },
            fee_sats: { type: 'string' },
          },
          additionalProperties: false,
        },
        LightningPaymentDetails: {
          type: 'object',
          required: [
            'payment_id',
            'status',
            'mode',
            'checkout_url',
            'independent_invoices',
            'customer_wallet_payments',
            'fake_single_payment_split',
            'merchant',
            'fee',
          ],
          properties: {
            payment_id: { type: 'string' },
            status: enumSchema(PAYMENT_STATUSES),
            mode: {
              type: 'string',
              enum: ['MERCHANT_PAID_PERIODIC', 'CUSTOMER_DUAL_INVOICE'],
            },
            checkout_url: { type: ['string', 'null'], format: 'uri' },
            independent_invoices: { type: 'integer', enum: [1, 2] },
            customer_wallet_payments: { type: 'integer', enum: [1, 2] },
            fake_single_payment_split: { type: 'boolean', enum: [false] },
            merchant: {
              type: 'object',
              required: [
                'payment_request',
                'payment_hash',
                'node_pubkey',
                'amount_sats',
                'status',
              ],
              properties: {
                payment_request: { type: ['string', 'null'] },
                payment_hash: { type: ['string', 'null'] },
                node_pubkey: { type: ['string', 'null'] },
                amount_sats: { type: 'string' },
                status: { type: 'string' },
              },
              additionalProperties: false,
            },
            fee: {
              type: 'object',
              required: [
                'payment_request',
                'payment_hash',
                'node_pubkey',
                'amount_sats',
                'status',
                'obligation_id',
              ],
              properties: {
                payment_request: { type: ['string', 'null'] },
                payment_hash: { type: ['string', 'null'] },
                node_pubkey: { type: ['string', 'null'] },
                amount_sats: { type: 'string' },
                status: { type: 'string' },
                obligation_id: { type: ['string', 'null'] },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
        PublicCheckoutView: {
          type: 'object',
          required: [
            'id',
            'status',
            'rail',
            'orchestration',
            'fee_mode',
            'lightning_fee_strategy',
            'plan_kind',
            'fee_bps',
            'settlement_status',
            'expires_at',
            'return_url',
            'amounts',
            'merchant_payment_status',
            'fee_payment_status',
            'selected_rail',
            'bitcoin',
            'lightning',
            'fee_obligation_id',
            'proofs',
          ],
          properties: {
            id: { type: 'string' },
            status: enumSchema(PAYMENT_STATUSES),
            rail: enumSchema(PAYMENT_RAILS),
            orchestration: { type: 'string', enum: ['ONCHAIN', 'LIGHTNING', 'BOTH'] },
            fee_mode: enumSchema(FEE_MODES),
            lightning_fee_strategy: enumSchema(LIGHTNING_FEE_STRATEGIES),
            plan_kind: { type: 'string', enum: ['DUAL_OUTPUT', 'MERCHANT_PAID_PERIODIC'] },
            fee_bps: { type: 'integer' },
            settlement_status: enumSchema(PAYMENT_STATUSES),
            expires_at: { type: ['string', 'null'], format: 'date-time' },
            return_url: { type: ['string', 'null'] },
            amounts: {
              type: 'object',
              properties: {
                merchant_sats: { type: 'string' },
                fee_sats: { type: 'string' },
                total_sats: { type: 'string' },
                fiat_amount_minor: { type: ['string', 'null'] },
                fiat_currency: { type: ['string', 'null'] },
                exchange_rate_minor_per_btc: { type: ['string', 'null'] },
              },
              additionalProperties: false,
            },
            merchant_payment_status: { type: 'string' },
            fee_payment_status: { type: 'string' },
            selected_rail: { type: ['string', 'null'] },
            bitcoin: { type: ['object', 'null'], additionalProperties: true },
            lightning: { type: ['object', 'null'], additionalProperties: true },
            fee_obligation_id: { type: ['string', 'null'] },
            proofs: {
              type: 'object',
              required: [
                'bitcoin_txid',
                'bitcoin_merchant_outpoint',
                'bitcoin_fee_outpoint',
                'lightning_merchant_r_hash',
                'lightning_fee_r_hash',
              ],
              properties: {
                bitcoin_txid: { type: ['string', 'null'] },
                bitcoin_merchant_outpoint: { type: ['string', 'null'] },
                bitcoin_fee_outpoint: { type: ['string', 'null'] },
                lightning_merchant_r_hash: { type: ['string', 'null'] },
                lightning_fee_r_hash: { type: ['string', 'null'] },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
        FeeObligationPublic: {
          type: 'object',
          required: [
            'id',
            'payment_intent_id',
            'amount_sats',
            'status',
            'reason',
            'due_at',
            'paid_at',
            'created_at',
          ],
          properties: {
            id: { type: 'string' },
            payment_intent_id: { type: ['string', 'null'] },
            amount_sats: { type: 'string' },
            status: {
              type: 'string',
              enum: ['OPEN', 'INVOICED', 'PAID', 'CANCELLED', 'WRITTEN_OFF'],
            },
            reason: { type: 'string' },
            due_at: { type: ['string', 'null'], format: 'date-time' },
            paid_at: { type: ['string', 'null'], format: 'date-time' },
            created_at: { type: 'string', format: 'date-time' },
            api_key_id: { type: ['string', 'null'] },
          },
          additionalProperties: false,
        },
        CreateMicroCreditAccountRequest: {
          type: 'object',
          required: ['customerRef'],
          properties: {
            customerRef: { type: 'string', minLength: 1, maxLength: 255 },
            apiKeyId: { type: 'string', minLength: 1 },
          },
          additionalProperties: false,
        },
        CreateMicroCreditTopupRequest: {
          type: 'object',
          required: ['amountSats'],
          properties: {
            amountSats: { type: 'string', pattern: '^\\d+$', description: 'Integer sats >= 1' },
            memo: { type: 'string', maxLength: 500 },
          },
          additionalProperties: false,
        },
        DebitMicroCreditRequest: {
          type: 'object',
          required: ['amountMsats'],
          properties: {
            amountMsats: { type: 'string', pattern: '^\\d+$', description: 'Integer msats > 0' },
            memo: { type: 'string', maxLength: 500 },
            paymentIntentId: { type: 'string', maxLength: 128 },
          },
          additionalProperties: false,
        },
        MicroCreditLedgerEntry: {
          type: 'object',
          required: [
            'id',
            'direction',
            'amount_msats',
            'idempotency_key',
            'payment_intent_id',
            'memo',
            'created_at',
          ],
          properties: {
            id: { type: 'string' },
            direction: { type: 'string', enum: ['CREDIT', 'DEBIT'] },
            amount_msats: { type: 'string' },
            idempotency_key: { type: 'string' },
            payment_intent_id: { type: ['string', 'null'] },
            memo: { type: ['string', 'null'] },
            created_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        MicroCreditAccount: {
          type: 'object',
          required: [
            'id',
            'customer_ref',
            'balance_msats',
            'balance_sats',
            'remainder_msats',
            'total_credited_msats',
            'total_debited_msats',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            customer_ref: { type: 'string' },
            balance_msats: { type: 'string' },
            balance_sats: { type: 'string' },
            remainder_msats: { type: 'string' },
            total_credited_msats: { type: 'string' },
            total_debited_msats: { type: 'string' },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
            recent_entries: {
              type: 'array',
              items: { $ref: '#/components/schemas/MicroCreditLedgerEntry' },
            },
          },
          additionalProperties: false,
        },
        MicroCreditTopupResponse: {
          type: 'object',
          required: [
            'account_id',
            'payment',
            'amount_sats',
            'amount_msats',
            'credited',
            'message',
          ],
          properties: {
            account_id: { type: 'string' },
            payment: { $ref: '#/components/schemas/PaymentResponse' },
            amount_sats: { type: 'string' },
            amount_msats: { type: 'string' },
            credited: { type: 'boolean', enum: [false] },
            message: { type: 'string' },
          },
          additionalProperties: false,
        },
        MicroCreditDebitResponse: {
          type: 'object',
          required: ['account', 'entry', 'replay'],
          properties: {
            account: { $ref: '#/components/schemas/MicroCreditAccount' },
            entry: { $ref: '#/components/schemas/MicroCreditLedgerEntry' },
            replay: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        WebhookDeliveryPublic: {
          type: 'object',
          required: [
            'id',
            'webhook_endpoint_id',
            'event_type',
            'event_id',
            'status',
            'status_code',
            'attempts',
            'next_attempt_at',
            'last_error',
            'created_at',
          ],
          properties: {
            id: { type: 'string' },
            webhook_endpoint_id: { type: 'string' },
            event_type: enumSchema(WEBHOOK_EVENT_TYPES),
            event_id: { type: 'string' },
            status: {
              type: 'string',
              enum: ['PENDING', 'SUCCESS', 'FAILED', 'DEAD_LETTER'],
            },
            status_code: { type: ['integer', 'null'] },
            attempts: { type: 'integer' },
            next_attempt_at: { type: ['string', 'null'], format: 'date-time' },
            last_error: { type: ['string', 'null'] },
            created_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        SettleFeeObligationRequest: {
          type: 'object',
          properties: {
            memo: { type: 'string', minLength: 1, maxLength: 200 },
            expirySeconds: {
              type: 'integer',
              minimum: 1,
              maximum: 604800,
            },
          },
          additionalProperties: false,
        },
        SettleFeeObligationResponse: {
          type: 'object',
          required: [
            'fee_obligation_id',
            'amount_sats',
            'payment_request',
            'payment_hash',
            'fee_node_pubkey',
            'status',
          ],
          properties: {
            fee_obligation_id: { type: 'string' },
            amount_sats: { type: 'string' },
            payment_request: { type: 'string' },
            payment_hash: { type: 'string' },
            fee_node_pubkey: { type: 'string' },
            status: {
              type: 'string',
              enum: ['OPEN', 'INVOICED', 'PAID', 'CANCELLED', 'WRITTEN_OFF'],
            },
          },
          additionalProperties: false,
        },
        LedgerEntryPublic: {
          type: 'object',
          required: [
            'id',
            'journal_code',
            'payment_intent_id',
            'description',
            'created_at',
            'lines',
          ],
          properties: {
            id: { type: 'string' },
            journal_code: { type: 'string' },
            payment_intent_id: { type: ['string', 'null'] },
            description: { type: ['string', 'null'] },
            api_key_id: { type: ['string', 'null'] },
            created_at: { type: 'string', format: 'date-time' },
            lines: {
              type: 'array',
              items: {
                type: 'object',
                required: ['account_code', 'direction', 'amount_sats', 'memo'],
                properties: {
                  account_code: { type: 'string' },
                  direction: { type: 'string', enum: ['DEBIT', 'CREDIT'] },
                  amount_sats: { type: 'string' },
                  memo: { type: ['string', 'null'] },
                },
                additionalProperties: false,
              },
            },
          },
          additionalProperties: false,
        },
        ListLedgerEntriesResponse: {
          type: 'object',
          required: ['data', 'next_cursor'],
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/LedgerEntryPublic' },
            },
            next_cursor: { type: ['string', 'null'] },
          },
          additionalProperties: false,
        },
        CreateWebhookEndpointRequest: {
          type: 'object',
          required: ['url', 'eventTypes'],
          properties: {
            url: { type: 'string', format: 'uri' },
            eventTypes: {
              type: 'array',
              minItems: 1,
              items: enumSchema(WEBHOOK_EVENT_TYPES),
            },
            isActive: { type: 'boolean', default: true },
          },
          additionalProperties: false,
        },
        UpdateWebhookEndpointRequest: {
          type: 'object',
          properties: {
            url: { type: 'string', format: 'uri' },
            eventTypes: {
              type: 'array',
              minItems: 1,
              items: enumSchema(WEBHOOK_EVENT_TYPES),
            },
            isActive: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        WebhookEndpointPublic: {
          type: 'object',
          required: ['id', 'url', 'eventTypes', 'isActive', 'createdAt', 'updatedAt'],
          properties: {
            id: { type: 'string' },
            url: { type: 'string', format: 'uri' },
            eventTypes: {
              type: 'array',
              items: enumSchema(WEBHOOK_EVENT_TYPES),
            },
            isActive: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        WebhookEndpointCreated: {
          allOf: [
            { $ref: '#/components/schemas/WebhookEndpointPublic' },
            {
              type: 'object',
              required: ['secret'],
              properties: {
                secret: {
                  type: 'string',
                  description: 'HMAC secret; returned only on create. Store securely.',
                },
              },
            },
          ],
        },
        WebhookEnvelope: {
          type: 'object',
          required: ['id', 'type', 'created_at', 'data'],
          properties: {
            id: { type: 'string' },
            type: enumSchema(WEBHOOK_EVENT_TYPES),
            created_at: { type: 'string', format: 'date-time' },
            data: { type: 'object', additionalProperties: true },
          },
          additionalProperties: false,
        },
        WebhookDeliveryReplayResponse: {
          type: 'object',
          required: ['id', 'status', 'event_type', 'attempts', 'next_attempt_at'],
          properties: {
            id: { type: 'string' },
            status: { type: 'string' },
            event_type: enumSchema(WEBHOOK_EVENT_TYPES),
            attempts: { type: 'integer' },
            next_attempt_at: { type: ['string', 'null'], format: 'date-time' },
          },
          additionalProperties: false,
        },
        CreateBillingPlanRequest: {
          type: 'object',
          required: ['name', 'kind', 'amountMinor', 'currency'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', maxLength: 2000 },
            kind: enumSchema(BILLING_PLAN_KINDS),
            interval: enumSchema(BILLING_INTERVALS),
            amountMinor: { type: 'string', pattern: '^[0-9]+$' },
            currency: { type: 'string', minLength: 3, maxLength: 10 },
            defaultFxPolicy: enumSchema(FX_POLICIES),
            gracePeriodDays: { type: 'integer', minimum: 0, maximum: 90 },
            metadata: { type: 'object', additionalProperties: true },
          },
          additionalProperties: false,
        },
        UpdateBillingPlanRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: ['string', 'null'], maxLength: 2000 },
            active: { type: 'boolean' },
            gracePeriodDays: { type: 'integer', minimum: 0, maximum: 90 },
            defaultFxPolicy: enumSchema(FX_POLICIES),
            metadata: { type: 'object', additionalProperties: true },
          },
          additionalProperties: false,
        },
        BillingPlan: {
          type: 'object',
          required: [
            'id',
            'name',
            'description',
            'kind',
            'interval',
            'amount_minor',
            'currency',
            'default_fx_policy',
            'grace_period_days',
            'active',
            'metadata',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            description: { type: ['string', 'null'] },
            kind: enumSchema(BILLING_PLAN_KINDS),
            interval: { type: ['string', 'null'] },
            amount_minor: { type: 'string' },
            currency: { type: 'string' },
            default_fx_policy: enumSchema(FX_POLICIES),
            grace_period_days: { type: 'integer' },
            active: { type: 'boolean' },
            metadata: { type: ['object', 'null'], additionalProperties: true },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        CreateMandateRequest: {
          type: 'object',
          required: ['customerRef', 'nwcUri', 'maxAmountMsat'],
          properties: {
            customerRef: { type: 'string', minLength: 1, maxLength: 255 },
            nwcUri: {
              type: 'string',
              minLength: 20,
              maxLength: 4000,
              description:
                'nostr+walletconnect:// URI — accepted once at create, never echoed in responses.',
            },
            maxAmountMsat: { type: 'string', pattern: '^[0-9]+$' },
            period: enumSchema(MANDATE_PERIODS),
            expiresAt: { type: 'string', format: 'date-time' },
            metadata: { type: 'object', additionalProperties: true },
          },
          additionalProperties: false,
        },
        Mandate: {
          type: 'object',
          required: [
            'id',
            'customer_ref',
            'nwc_pubkey_hint',
            'max_amount_msat',
            'period',
            'spent_msat_in_period',
            'status',
            'expires_at',
            'metadata',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            customer_ref: { type: 'string' },
            nwc_pubkey_hint: { type: ['string', 'null'] },
            max_amount_msat: { type: 'string' },
            period: enumSchema(MANDATE_PERIODS),
            spent_msat_in_period: { type: 'string' },
            status: enumSchema(MANDATE_STATUSES),
            expires_at: { type: ['string', 'null'], format: 'date-time' },
            metadata: { type: ['object', 'null'], additionalProperties: true },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        CreateSubscriptionRequest: {
          type: 'object',
          required: ['planId', 'customerRef'],
          properties: {
            planId: { type: 'string', minLength: 1 },
            customerRef: { type: 'string', minLength: 1, maxLength: 255 },
            mandateId: { type: 'string', minLength: 1 },
            trialDays: { type: 'integer', minimum: 0, maximum: 365 },
            metadata: { type: 'object', additionalProperties: true },
            apiKeyId: { type: 'string', minLength: 1 },
          },
          additionalProperties: false,
        },
        RenewSubscriptionRequest: {
          type: 'object',
          properties: {
            preview: {
              type: 'boolean',
              default: false,
              description: 'When true, return preview without creating cycle.',
            },
          },
          additionalProperties: false,
        },
        Subscription: {
          type: 'object',
          required: [
            'id',
            'plan_id',
            'customer_ref',
            'mandate_id',
            'status',
            'current_period_start',
            'current_period_end',
            'next_billing_at',
            'dunning_attempt_count',
            'grace_ends_at',
            'cancelled_at',
            'metadata',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            plan_id: { type: 'string' },
            customer_ref: { type: 'string' },
            mandate_id: { type: ['string', 'null'] },
            status: enumSchema(SUBSCRIPTION_STATUSES),
            current_period_start: { type: 'string', format: 'date-time' },
            current_period_end: { type: 'string', format: 'date-time' },
            next_billing_at: { type: 'string', format: 'date-time' },
            dunning_attempt_count: { type: 'integer' },
            grace_ends_at: { type: ['string', 'null'], format: 'date-time' },
            cancelled_at: { type: ['string', 'null'], format: 'date-time' },
            metadata: { type: ['object', 'null'], additionalProperties: true },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        RenewSubscriptionResponse: {
          type: 'object',
          required: ['subscription', 'cycle', 'preview'],
          properties: {
            subscription: { $ref: '#/components/schemas/Subscription' },
            cycle: {
              type: 'object',
              required: [
                'id',
                'payment_intent_id',
                'nwc_attempted',
                'nwc_succeeded',
                'invoice_fallback',
                'amount_minor',
                'currency',
              ],
              properties: {
                id: { type: 'string' },
                payment_intent_id: { type: ['string', 'null'] },
                nwc_attempted: { type: 'boolean' },
                nwc_succeeded: { type: 'boolean' },
                invoice_fallback: { type: 'boolean' },
                amount_minor: { type: 'string' },
                currency: { type: 'string' },
              },
              additionalProperties: false,
            },
            payment: { type: ['object', 'null'], additionalProperties: true },
            preview: { type: 'boolean' },
            fallback_reason: { type: 'string' },
          },
          additionalProperties: false,
        },
        CreateInstallmentPlanRequest: {
          type: 'object',
          required: ['customerRef', 'targetAmountMinor', 'currency'],
          properties: {
            planId: { type: 'string', minLength: 1 },
            customerRef: { type: 'string', minLength: 1, maxLength: 255 },
            targetAmountMinor: { type: 'string', pattern: '^[0-9]+$' },
            currency: { type: 'string', minLength: 3, maxLength: 10 },
            fxPolicy: enumSchema(FX_POLICIES),
            targetMsat: { type: 'string', pattern: '^[0-9]+$' },
            expiresAt: { type: 'string', format: 'date-time' },
            metadata: { type: 'object', additionalProperties: true },
            apiKeyId: { type: 'string', minLength: 1 },
          },
          additionalProperties: false,
        },
        CreateInstallmentPaymentRequest: {
          type: 'object',
          properties: {
            amountMinor: { type: 'string', pattern: '^[0-9]+$' },
            amountMsat: { type: 'string', pattern: '^[0-9]+$' },
            scheduledNext: { type: 'boolean' },
            metadata: { type: 'object', additionalProperties: true },
          },
          additionalProperties: false,
        },
        RecordInstallmentSettlementRequest: {
          type: 'object',
          required: ['installmentPaymentId', 'amountMsat', 'evidenceId'],
          properties: {
            installmentPaymentId: { type: 'string', minLength: 1 },
            paymentIntentId: { type: 'string', minLength: 1 },
            amountMsat: { type: 'string', pattern: '^[0-9]+$' },
            amountMinor: { type: 'string', pattern: '^[0-9]+$' },
            evidenceId: { type: 'string', minLength: 1 },
            expectedVersion: { type: 'integer', minimum: 0 },
          },
          additionalProperties: false,
        },
        InstallmentPayment: {
          type: 'object',
          required: [
            'id',
            'installment_plan_id',
            'payment_intent_id',
            'amount_minor',
            'amount_msat',
            'fee_msat',
            'settled',
            'settled_at',
            'idempotency_key',
            'created_at',
          ],
          properties: {
            id: { type: 'string' },
            installment_plan_id: { type: 'string' },
            payment_intent_id: { type: ['string', 'null'] },
            amount_minor: { type: ['string', 'null'] },
            amount_msat: { type: 'string' },
            fee_msat: { type: 'string' },
            settled: { type: 'boolean' },
            settled_at: { type: ['string', 'null'], format: 'date-time' },
            idempotency_key: { type: 'string' },
            created_at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
        InstallmentPlan: {
          type: 'object',
          required: [
            'id',
            'plan_id',
            'customer_ref',
            'status',
            'target_amount_minor',
            'currency',
            'fx_policy',
            'target_msat',
            'paid_msat',
            'paid_minor',
            'overpaid_msat',
            'fee_msat_accrued',
            'fee_bps',
            'progress_bps',
            'expires_at',
            'version',
            'metadata',
            'created_at',
            'updated_at',
          ],
          properties: {
            id: { type: 'string' },
            plan_id: { type: ['string', 'null'] },
            customer_ref: { type: 'string' },
            status: enumSchema(INSTALLMENT_PLAN_STATUSES),
            target_amount_minor: { type: 'string' },
            currency: { type: 'string' },
            fx_policy: enumSchema(FX_POLICIES),
            target_msat: { type: 'string' },
            paid_msat: { type: 'string' },
            paid_minor: { type: 'string' },
            overpaid_msat: { type: 'string' },
            fee_msat_accrued: { type: 'string' },
            fee_bps: { type: 'integer' },
            progress_bps: { type: 'integer', minimum: 0, maximum: 10000 },
            expires_at: { type: ['string', 'null'], format: 'date-time' },
            version: { type: 'integer' },
            metadata: { type: ['object', 'null'], additionalProperties: true },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
            payments: {
              type: 'array',
              items: { $ref: '#/components/schemas/InstallmentPayment' },
            },
          },
          additionalProperties: false,
        },
        CreateInstallmentPartialPaymentResponse: {
          type: 'object',
          required: ['plan', 'installment_payment', 'payment'],
          properties: {
            plan: { $ref: '#/components/schemas/InstallmentPlan' },
            installment_payment: { $ref: '#/components/schemas/InstallmentPayment' },
            payment: { type: ['object', 'null'], additionalProperties: true },
          },
          additionalProperties: false,
        },
        CreateReconciliationRunRequest: {
          type: 'object',
          properties: {
            merchantId: { type: 'string', minLength: 1 },
            paymentIds: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
            },
          },
          additionalProperties: false,
        },
        ReconciliationRunResponse: {
          type: 'object',
          required: [
            'id',
            'merchant_id',
            'status',
            'started_at',
            'finished_at',
            'summary',
            'discrepancies',
          ],
          properties: {
            id: { type: 'string' },
            merchant_id: { type: ['string', 'null'] },
            status: { type: 'string' },
            started_at: { type: 'string', format: 'date-time' },
            finished_at: { type: ['string', 'null'], format: 'date-time' },
            summary: { type: 'object', additionalProperties: true },
            discrepancies: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  payment_intent_id: { type: ['string', 'null'] },
                  kind: { type: 'string' },
                  expected: { type: 'object', additionalProperties: true },
                  observed: { type: 'object', additionalProperties: true },
                  status: { type: 'string' },
                  notes: { type: ['string', 'null'] },
                  created_at: { type: 'string', format: 'date-time' },
                },
                additionalProperties: true,
              },
            },
          },
          additionalProperties: false,
        },
        ReconciliationByApiKeyBusiness: {
          type: 'object',
          required: [
            'apiKeyId',
            'keyPrefix',
            'label',
            'businessName',
            'paymentCount',
            'settledMerchantMsat',
            'feeObligationMsat',
            'settledFeeMsat',
            'discrepancyMsat',
            'status',
          ],
          properties: {
            apiKeyId: { type: ['string', 'null'] },
            keyPrefix: { type: ['string', 'null'] },
            label: { type: ['string', 'null'] },
            businessName: { type: ['string', 'null'] },
            paymentCount: { type: 'integer', minimum: 0 },
            settledMerchantMsat: { type: 'string' },
            feeObligationMsat: { type: 'string' },
            settledFeeMsat: { type: 'string' },
            discrepancyMsat: { type: 'string' },
            status: { type: 'string', enum: ['CLEAN', 'DISCREPANCIES_FOUND'] },
          },
          additionalProperties: false,
        },
        ReconciliationByApiKeyResponse: {
          type: 'object',
          required: ['businesses', 'allBusinesses'],
          properties: {
            businesses: {
              type: 'array',
              items: { $ref: '#/components/schemas/ReconciliationByApiKeyBusiness' },
            },
            allBusinesses: { $ref: '#/components/schemas/ReconciliationByApiKeyBusiness' },
          },
          additionalProperties: false,
        },
      },
    },
  };
}
