import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getApiBaseUrl, formatApiError } from '../api/client.js';
import type { ApiKeyCreated, ApiKeyPublic, WebhookDelivery, WebhookEndpoint, WebhookEventType } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { StatusBadge, ensureBadgeStyles } from '../components/StatusBadge.js';
import { apiKeyBusinessLabel, apiKeyEnvPrefix } from '../lib/apiKeyLabel.js';

const ALL_EVENT_TYPES: WebhookEventType[] = [
  'payment.payment_ready',
  'payment.payment_detected',
  'payment.partially_paid',
  'payment.paid',
  'payment.accounted',
  'payment.expired',
  'payment.underpaid',
  'fee_obligation.created',
  'fee_obligation.paid',
];

const SCOPES = [
  'payments:read',
  'payments:write',
  'webhooks:manage',
  'wallets:manage',
  'ledger:read',
] as const;

export function DevelopersPage() {
  ensureBadgeStyles();
  const { client } = useAuth();
  const [apiKeys, setApiKeys] = useState<ApiKeyPublic[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [openapiTitle, setOpenapiTitle] = useState<string | null>(null);
  const [openapiVersion, setOpenapiVersion] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [businessName, setBusinessName] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [keyLive, setKeyLive] = useState(false);
  const [keyScopes, setKeyScopes] = useState<Array<(typeof SCOPES)[number]>>(['payments:read']);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventType[]>(['payment.paid']);

  async function reload() {
    const [keys, hooks, deliveryList, openapi] = await Promise.all([
      client.listApiKeys(),
      client.listWebhooks(),
      client.listWebhookDeliveries(),
      client.getOpenApiDocument(),
    ]);
    setApiKeys(keys.data);
    setWebhooks(hooks.data);
    setDeliveries(deliveryList.data);
    setOpenapiTitle(openapi.info?.title ?? 'SatoshiFlow API');
    setOpenapiVersion(openapi.info?.version ?? '—');
  }

  useEffect(() => {
    void (async () => {
      try {
        await reload();
      } catch (err) {
        setError(formatApiError(err));
      }
    })();
  }, [client]);

  const sdkSnippet = useMemo(() => {
    const base = getApiBaseUrl();
    return `import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

const sf = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY!, // sf_test_… or sf_live_…
  baseUrl: '${base}',
  // sandbox default: https://sandbox.api.satoshiflow.dev
});

const payments = await sf.payments.list({ limit: 10 });`;
  }, []);

  async function onCreateKey(event: FormEvent) {
    event.preventDefault();
    try {
      const keyBody: {
        scopes: Array<(typeof SCOPES)[number]>;
        isLive: boolean;
        name?: string;
        label?: string;
        businessName?: string;
      } = {
        scopes: [...keyScopes],
        isLive: keyLive,
      };
      if (businessName.trim().length > 0) {
        keyBody.businessName = businessName.trim();
      }
      if (keyLabel.trim().length > 0) {
        keyBody.label = keyLabel.trim();
        keyBody.name = keyLabel.trim();
      } else if (businessName.trim().length > 0) {
        keyBody.name = businessName.trim();
      }
      const created: ApiKeyCreated = await client.createApiKey(keyBody);
      setCreatedKey(created.secret);
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onRevokeKey(id: string) {
    try {
      await client.revokeApiKey(id);
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onCreateWebhook(event: FormEvent) {
    event.preventDefault();
    try {
      const created = await client.createWebhook({
        url: webhookUrl,
        eventTypes: webhookEvents,
        isActive: true,
      });
      if (created.secret) {
        setCreatedWebhookSecret(created.secret);
      }
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onToggleWebhook(hook: WebhookEndpoint) {
    try {
      await client.updateWebhook(hook.id, { isActive: !hook.isActive });
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onDeleteWebhook(id: string) {
    try {
      await client.deleteWebhook(id);
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function onReplayDelivery(id: string) {
    try {
      await client.replayWebhookDelivery(id);
      await reload();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Developer Portal</h2>
        <p>API keys, webhooks, delivery logs, and SDK quickstart backed by /v1/openapi.json.</p>
      </header>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h3 className="section-title">API keys</h3>
        <form className="stack" onSubmit={(e) => void onCreateKey(e)}>
          <div className="form-field">
            <label htmlFor="businessName">Business Name</label>
            <input id="businessName" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="keyLabel">Label</label>
            <input id="keyLabel" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} />
          </div>
          <div className="form-field">
            <label>
              <input type="checkbox" checked={keyLive} onChange={(e) => setKeyLive(e.target.checked)} /> Live key
              (sf_live_)
            </label>
          </div>
          <fieldset className="form-field">
            <legend>Scopes</legend>
            {SCOPES.map((scope) => (
              <label key={scope} style={{ display: 'block' }}>
                <input
                  type="checkbox"
                  checked={keyScopes.includes(scope)}
                  onChange={(e) => {
                    setKeyScopes((prev) =>
                      e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope),
                    );
                  }}
                />{' '}
                {scope}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="btn btn-primary">
            Create API key
          </button>
        </form>
        {createdKey && (
          <div className="alert alert-success" style={{ marginTop: '1rem' }}>
            Secret (shown once): <span className="mono">{createdKey}</span>
          </div>
        )}
        <div className="table-wrap" style={{ marginTop: '1rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Business</th>
                <th>Prefix</th>
                <th>Scopes</th>
                <th>Env</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {apiKeys.map((key) => (
                <tr key={key.id}>
                  <td>
                    <span className="business-tag">{apiKeyBusinessLabel(key)}</span>
                  </td>
                  <td className="mono">{apiKeyEnvPrefix(key)}</td>
                  <td className="mono">{key.scopes.join(', ')}</td>
                  <td>{key.isLive ? 'live' : 'test'}</td>
                  <td className="muted">{new Date(key.createdAt).toLocaleString()}</td>
                  <td>
                    {!key.revokedAt && (
                      <button type="button" className="btn btn-danger" onClick={() => void onRevokeKey(key.id)}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Webhooks</h3>
        <form className="stack" onSubmit={(e) => void onCreateWebhook(e)}>
          <div className="form-field">
            <label htmlFor="webhookUrl">Endpoint URL</label>
            <input id="webhookUrl" type="url" required value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
          </div>
          <fieldset className="form-field">
            <legend>Event types</legend>
            {ALL_EVENT_TYPES.map((eventType) => (
              <label key={eventType} style={{ display: 'block' }}>
                <input
                  type="checkbox"
                  checked={webhookEvents.includes(eventType)}
                  onChange={(e) => {
                    setWebhookEvents((prev) =>
                      e.target.checked ? [...prev, eventType] : prev.filter((t) => t !== eventType),
                    );
                  }}
                />{' '}
                {eventType}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="btn btn-primary">
            Create webhook
          </button>
        </form>
        {createdWebhookSecret && (
          <div className="alert alert-success" style={{ marginTop: '1rem' }}>
            Webhook secret: <span className="mono">{createdWebhookSecret}</span>
          </div>
        )}
        <div className="table-wrap" style={{ marginTop: '1rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>URL</th>
                <th>Events</th>
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {webhooks.map((hook) => (
                <tr key={hook.id}>
                  <td>{hook.url}</td>
                  <td className="mono">{hook.eventTypes.join(', ')}</td>
                  <td>{hook.isActive ? 'yes' : 'no'}</td>
                  <td>
                    <button type="button" className="btn btn-ghost" onClick={() => void onToggleWebhook(hook)}>
                      {hook.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ marginLeft: '0.5rem' }}
                      onClick={() => void onDeleteWebhook(hook.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Delivery log</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Error</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {deliveries.map((delivery) => (
                <tr key={delivery.id}>
                  <td className="mono">{delivery.event_type}</td>
                  <td>
                    <StatusBadge label={delivery.status} />
                  </td>
                  <td>{delivery.attempts}</td>
                  <td className="muted">{delivery.last_error ?? '—'}</td>
                  <td>
                    <button type="button" className="btn btn-ghost" onClick={() => void onReplayDelivery(delivery.id)}>
                      Replay
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">OpenAPI & SDK quickstart</h3>
        <p className="muted">
          {openapiTitle} v{openapiVersion} · session UI uses JWT; server integrations use{' '}
          <span className="mono">@satoshiflow/sdk-js</span> with API keys.
        </p>
        <pre className="code-block">{sdkSnippet}</pre>
        <p className="muted">Example client type: SatoshiFlowClient</p>
      </div>
    </>
  );
}