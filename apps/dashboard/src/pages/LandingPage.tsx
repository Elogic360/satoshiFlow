import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getApiBaseUrl } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.js';
import './landing.css';

const PAYMENT_MODES = [
  {
    id: 'checkout',
    title: 'One-Time Checkout',
    blurb: 'Hosted Bitcoin and Lightning invoices with a 0.5% live fee.',
    detail:
      'Create a payment intent, send the customer to hosted checkout, and settle merchant sats plus the platform fee split without taking custody of keys or coins.',
  },
  {
    id: 'subscriptions',
    title: 'Recurring Subscriptions + NWC NIP-47',
    blurb: 'Plans, dunning, and wallet-connect mandates.',
    detail:
      'Bill on DAILY through YEARLY intervals. Attach an NWC NIP-47 mandate with a spend cap and period so renewals can pull from the customer wallet, with invoice fallback and grace windows.',
  },
  {
    id: 'layaway',
    title: 'Pay Small Small Layaway',
    blurb: 'Instalments with fiat-pegged or fixed crypto targets.',
    detail:
      'Open a layaway plan, collect partial payments, and track paidMinor against targetAmountMinor. FX policy stays visible: FIXED_CRYPTO_TARGET, FIAT_PEGGED_DYNAMIC, or STABLECOIN_1_TO_1.',
  },
  {
    id: 'microcredits',
    title: 'L402 Micro-Credits',
    blurb: 'Prepaid millisatoshi balances for metered APIs.',
    detail:
      'Issue L402 challenges, top up prepaid accounts in sats, and debit usage in msats. Balances stay merchant-scoped and never require SatoshiFlow to hold customer keys.',
  },
  {
    id: 'multirail',
    title: 'Future Multi-Rail USDT/USDC SettlementRail',
    blurb: 'Same ledger model, additional settlement rails later.',
    detail:
      'The payment engine is rail-shaped. Bitcoin and Lightning ship today; USDT/USDC SettlementRail is the planned expansion that keeps merchant-direct receipts and fee obligations on one journal.',
  },
] as const;

export function LandingPage() {
  const auth = useAuth();
  const [modeId, setModeId] = useState<(typeof PAYMENT_MODES)[number]['id']>('checkout');
  const [sdkTab, setSdkTab] = useState<'js' | 'python'>('js');
  const selected = PAYMENT_MODES.find((mode) => mode.id === modeId) ?? PAYMENT_MODES[0];
  const apiBase = getApiBaseUrl();

  const jsSnippet = useMemo(
    () => `import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

const sf = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY!, // sf_test_… or sf_live_…
  baseUrl: '${apiBase}',
});

const payments = await sf.payments.list({ limit: 10 });`,
    [apiBase],
  );

  const pySnippet = useMemo(
    () => `from satoshiflow import SatoshiFlowClient

client = SatoshiFlowClient(api_key="sf_test_…")  # or sf_live_…
payments = client.payments.list({"limit": 10})`,
    [],
  );

  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" className="landing-brand">
          <span className="landing-mark">₿</span>
          SatoshiFlow
        </Link>
        <nav className="landing-nav-links" aria-label="Landing">
          {auth.isAuthenticated ? (
            <Link className="landing-btn landing-btn-primary" to="/dashboard">
              Dashboard
            </Link>
          ) : (
            <>
              <Link className="landing-btn landing-btn-ghost" to="/login">
                Sign In
              </Link>
              <Link className="landing-btn landing-btn-primary" to="/register">
                Create Free Account
              </Link>
            </>
          )}
        </nav>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-inner">
          <p className="landing-kicker">SatoshiFlow</p>
          <h1>Non-Custodial Bitcoin & Lightning Payment Infrastructure</h1>
          <p className="landing-hero-copy">$0 upfront, 0.5% flat live fee, zero custody. Watch-only descriptors, scoped macaroons, and merchant-direct settlement.</p>
          <div className="landing-hero-ctas">
            <Link className="landing-btn landing-btn-primary" to="/register">
              Create Free Account
            </Link>
            <Link className="landing-btn landing-btn-ghost" to="/login">
              Sign In
            </Link>
            <a className="landing-btn landing-btn-ghost" href="#architecture">
              Explore Architecture
            </a>
          </div>
        </div>
      </section>

      <section className="landing-section" id="modes">
        <h2>Five payment modes</h2>
        <p className="landing-lead">Pick a rail of commerce. Each mode writes to the same non-custodial ledger.</p>
        <div className="mode-grid">
          <div className="mode-list" role="list">
            {PAYMENT_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className="mode-card"
                aria-pressed={mode.id === selected.id}
                onClick={() => setModeId(mode.id)}
              >
                <strong>{mode.title}</strong>
                <span>{mode.blurb}</span>
              </button>
            ))}
          </div>
          <article className="mode-detail">
            <h3>{selected.title}</h3>
            <p>{selected.detail}</p>
          </article>
        </div>
      </section>

      <section className="landing-section" id="architecture">
        <h2>Non-custodial architecture & security</h2>
        <p className="landing-lead">SatoshiFlow orchestrates invoices and proofs. Keys and coins stay with the merchant.</p>
        <div className="arch-grid">
          <article className="arch-item">
            <h3>xpub / descriptors</h3>
            <p>On-chain receive uses watch-only output descriptors. Private keys, seeds, and xprv material are rejected.</p>
          </article>
          <article className="arch-item">
            <h3>Scoped macaroons</h3>
            <p>Lightning credentials are invoice-scoped macaroons or CLN runes. Admin macaroons never belong in the portal.</p>
          </article>
          <article className="arch-item">
            <h3>PSBT fee splits</h3>
            <p>Pay-to-many PSBTs route merchant sats and the 0.5% live fee without a custodial hop.</p>
          </article>
          <article className="arch-item">
            <h3>HMAC-SHA256 webhooks</h3>
            <p>Signed event deliveries let your stack verify payment, subscription, and layaway transitions.</p>
          </article>
        </div>
      </section>

      <section className="landing-section" id="developers">
        <h2>Multi-business API & DX</h2>
        <p className="landing-lead">
          Issue <span>sf_test_</span> and <span>sf_live_</span> keys per business, then call the same REST surface from
          JavaScript or Python.
        </p>
        <div className="dx-tabs" role="tablist" aria-label="SDK language">
          <button type="button" role="tab" aria-selected={sdkTab === 'js'} onClick={() => setSdkTab('js')}>
            JS / TS
          </button>
          <button type="button" role="tab" aria-selected={sdkTab === 'python'} onClick={() => setSdkTab('python')}>
            Python
          </button>
        </div>
        <pre className="landing-code">{sdkTab === 'js' ? jsSnippet : pySnippet}</pre>
      </section>

      <footer className="landing-footer">
        <div>SatoshiFlow · merchant-direct Bitcoin & Lightning</div>
        <nav aria-label="Footer">
          <Link to="/login">Sign In</Link>
          <Link to="/register">Register</Link>
          <a href={`${apiBase}/v1/openapi.json`}>OpenAPI docs</a>
        </nav>
      </footer>
    </div>
  );
}
