import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError, formatApiError } from '../api/client.js';
import type { MerchantWalletConfig } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import {
  validateLightningCredentials,
  validateWatchOnlyDescriptor,
} from '../lib/walletValidation.js';

export function WalletsPage() {
  const { client } = useAuth();
  const [config, setConfig] = useState<MerchantWalletConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [descriptor, setDescriptor] = useState('');
  const [network, setNetwork] = useState<'regtest' | 'testnet' | 'signet' | 'mainnet'>('regtest');
  const [onchainError, setOnchainError] = useState<string | null>(null);
  const [onchainSuccess, setOnchainSuccess] = useState<string | null>(null);

  const [nodePubkey, setNodePubkey] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [credentialHex, setCredentialHex] = useState('');
  const [credentialLabel, setCredentialLabel] = useState('');
  const [implementation, setImplementation] = useState<'LND' | 'CLN'>('LND');
  const [lightningError, setLightningError] = useState<string | null>(null);
  const [lightningSuccess, setLightningSuccess] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const wallet = await client.getWallets();
        setConfig(wallet);
        if (wallet.onchainDescriptor) {
          setDescriptor(wallet.onchainDescriptor);
        }
        if (wallet.onchainNetwork === 'mainnet' || wallet.onchainNetwork === 'testnet' || wallet.onchainNetwork === 'signet' || wallet.onchainNetwork === 'regtest') {
          setNetwork(wallet.onchainNetwork);
        }
        if (wallet.lightningNodePubkey) {
          setNodePubkey(wallet.lightningNodePubkey);
        }
        if (wallet.lightningEndpoint) {
          setEndpoint(wallet.lightningEndpoint);
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          setConfig(null);
          return;
        }
        setLoadError(formatApiError(err));
      }
    })();
  }, [client]);

  async function saveOnchain(event: FormEvent) {
    event.preventDefault();
    setOnchainError(null);
    setOnchainSuccess(null);
    const issue = validateWatchOnlyDescriptor(descriptor);
    if (issue) {
      setOnchainError(issue.message);
      return;
    }
    try {
      const saved = await client.putOnchainWallet({ descriptor: descriptor.trim(), network });
      setConfig(saved);
      setOnchainSuccess('Watch-only on-chain config saved.');
    } catch (err) {
      setOnchainError(formatApiError(err));
    }
  }

  async function saveLightning(event: FormEvent) {
    event.preventDefault();
    setLightningError(null);
    setLightningSuccess(null);
    const issue = validateLightningCredentials(credentialHex, credentialLabel);
    if (issue) {
      setLightningError(issue.message);
      return;
    }
    try {
      const body = {
        nodePubkey: nodePubkey.trim(),
        endpoint: endpoint.trim(),
        credentialHex: credentialHex.trim(),
        implementation,
        ...(credentialLabel.trim() ? { credentialLabel: credentialLabel.trim() } : {}),
      };
      const saved = await client.putLightningWallet(body);
      setConfig(saved);
      setLightningSuccess('Lightning node credentials saved (secret not echoed).');
      setCredentialHex('');
    } catch (err) {
      setLightningError(formatApiError(err));
    }
  }

  return (
    <>
      <header className="page-header">
        <h2>Wallets & Nodes</h2>
        <p>Watch-only Bitcoin descriptors and scoped Lightning macaroons / CLN runes.</p>
      </header>

      {loadError && <div className="alert alert-error">{loadError}</div>}

      <div className="alert alert-warning">
        SatoshiFlow is non-custodial. Never paste private keys, seeds, xprv, WIF, or admin.macaroon. The API rejects
        private key material.
      </div>

      {config && (
        <div className="card">
          <h3 className="section-title">Current config</h3>
          <p className="mono muted">
            On-chain: {config.onchainDescriptor ?? '—'} ({config.onchainNetwork ?? 'n/a'})
          </p>
          <p className="mono muted">
            Lightning: {config.lightningNodePubkey ?? '—'} @ {config.lightningEndpoint ?? '—'}
          </p>
        </div>
      )}

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Bitcoin watch-only</h3>
        <form className="form-grid" onSubmit={(e) => void saveOnchain(e)}>
          <div className="form-field">
            <label htmlFor="descriptor">Output descriptor or xpub</label>
            <textarea
              id="descriptor"
              rows={3}
              value={descriptor}
              onChange={(e) => setDescriptor(e.target.value)}
              placeholder="tr([fingerprint/86h/1h/0h]xpub…/0/*)…"
            />
          </div>
          <div className="form-field">
            <label htmlFor="network">Network</label>
            <select id="network" value={network} onChange={(e) => setNetwork(e.target.value as typeof network)}>
              <option value="regtest">regtest</option>
              <option value="testnet">testnet</option>
              <option value="signet">signet</option>
              <option value="mainnet">mainnet</option>
            </select>
          </div>
          {onchainError && <div className="alert alert-error">{onchainError}</div>}
          {onchainSuccess && <div className="alert alert-success">{onchainSuccess}</div>}
          <button type="submit" className="btn btn-primary">
            Save on-chain config
          </button>
        </form>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 className="section-title">Lightning node</h3>
        <form className="form-grid" onSubmit={(e) => void saveLightning(e)}>
          <div className="form-field">
            <label htmlFor="nodePubkey">Node pubkey (66 hex)</label>
            <input id="nodePubkey" value={nodePubkey} onChange={(e) => setNodePubkey(e.target.value)} required />
          </div>
          <div className="form-field">
            <label htmlFor="endpoint">gRPC / REST endpoint</label>
            <input id="endpoint" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} required />
          </div>
          <div className="form-field">
            <label htmlFor="credentialLabel">Credential label</label>
            <input
              id="credentialLabel"
              value={credentialLabel}
              onChange={(e) => setCredentialLabel(e.target.value)}
              placeholder="invoice-macaroon"
            />
          </div>
          <div className="form-field">
            <label htmlFor="credentialHex">Scoped macaroon / CLN rune (hex)</label>
            <textarea
              id="credentialHex"
              rows={3}
              value={credentialHex}
              onChange={(e) => setCredentialHex(e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="implementation">Implementation</label>
            <select
              id="implementation"
              value={implementation}
              onChange={(e) => setImplementation(e.target.value as 'LND' | 'CLN')}
            >
              <option value="LND">LND</option>
              <option value="CLN">CLN</option>
            </select>
          </div>
          {lightningError && <div className="alert alert-error">{lightningError}</div>}
          {lightningSuccess && <div className="alert alert-success">{lightningSuccess}</div>}
          <button type="submit" className="btn btn-primary">
            Save Lightning credentials
          </button>
        </form>
      </div>
    </>
  );
}