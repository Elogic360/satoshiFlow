import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getApiBaseUrl } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.js';
import { PaymentModeFlow } from './landing/PaymentModeFlow.js';
import { RoutingTopology3D } from './landing/RoutingTopology3D.js';
import { PAYMENT_MODES, type PaymentModeId } from './landing/paymentModes.js';
import { useCountUp, useInView, usePrefersReducedMotion } from './landing/hooks.js';
import './landing.css';

function RevealSection({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const [ref, inView] = useInView<HTMLElement>();
  return (
    <section
      ref={ref}
      id={id}
      className={`landing-section reveal ${inView ? 'is-visible' : ''} ${className ?? ''}`.trim()}
    >
      {children}
    </section>
  );
}

function MetricCounters() {
  const reducedMotion = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>();
  const fee = useCountUp(0.5, inView, reducedMotion, 1100);
  const merchant = useCountUp(99.5, inView, reducedMotion, 1300);
  const upfront = useCountUp(0, inView, reducedMotion, 700);

  return (
    <div ref={ref} className="hero-metrics" aria-label="Key pricing metrics">
      <div>
        <strong>${upfront.toFixed(0)}</strong>
        <span>upfront</span>
      </div>
      <div>
        <strong>{fee.toFixed(1)}%</strong>
        <span>flat live fee</span>
      </div>
      <div>
        <strong>{merchant.toFixed(1)}%</strong>
        <span>direct to merchant ₿</span>
      </div>
    </div>
  );
}

export function LandingPage() {
  const auth = useAuth();
  const reducedMotion = usePrefersReducedMotion();
  const [modeId, setModeId] = useState<PaymentModeId>('checkout');
  const [sdkTab, setSdkTab] = useState<'js' | 'python'>('js');
  const [copied, setCopied] = useState(false);
  const tabIndicatorRef = useRef<HTMLSpanElement | null>(null);
  const jsTabRef = useRef<HTMLButtonElement | null>(null);
  const pyTabRef = useRef<HTMLButtonElement | null>(null);
  const selected = PAYMENT_MODES.find((mode) => mode.id === modeId) ?? PAYMENT_MODES[0]!;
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

  const activeSnippet = sdkTab === 'js' ? jsSnippet : pySnippet;

  useEffect(() => {
    const indicator = tabIndicatorRef.current;
    const active = sdkTab === 'js' ? jsTabRef.current : pyTabRef.current;
    if (!indicator || !active) {
      return;
    }
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.transform = `translateX(${active.offsetLeft}px)`;
  }, [sdkTab]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`landing ${reducedMotion ? 'reduced-motion' : ''}`}>
      <header className="landing-nav">
        <Link to="/" className="landing-brand">
          <span className="landing-mark" aria-hidden="true">
            ₿
          </span>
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
        <div className="landing-hero-grid">
          <div className="landing-hero-inner">
            <p className="landing-kicker">SatoshiFlow</p>
            <h1>Non-Custodial Bitcoin & Lightning Payment Infrastructure</h1>
            <p className="landing-hero-copy">
              $0 upfront, 0.5% flat live fee, zero custody. Watch-only descriptors, scoped macaroons, and merchant-direct
              settlement.
            </p>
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
            <MetricCounters />
            <p className="hero-motif-line" aria-hidden="true">
              <span className="motif-dollar">$</span>
              <span>priced commerce</span>
              <span className="motif-sep" />
              <span className="motif-btc">₿</span>
              <span>settled on Bitcoin & Lightning</span>
            </p>
          </div>
          <RoutingTopology3D />
        </div>
      </section>

      <RevealSection id="modes">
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
            <PaymentModeFlow mode={selected} />
          </article>
        </div>
      </RevealSection>

      <RevealSection id="architecture">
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
      </RevealSection>

      <RevealSection id="developers">
        <h2>Multi-business API & DX</h2>
        <p className="landing-lead">
          Issue <span>sf_test_</span> and <span>sf_live_</span> keys per business, then call the same REST surface from
          JavaScript or Python.
        </p>
        <div className="dx-toolbar">
          <div className="dx-tabs" role="tablist" aria-label="SDK language">
            <span className="dx-tab-indicator" ref={tabIndicatorRef} aria-hidden="true" />
            <button
              ref={jsTabRef}
              type="button"
              role="tab"
              aria-selected={sdkTab === 'js'}
              onClick={() => setSdkTab('js')}
            >
              TypeScript / JS
            </button>
            <button
              ref={pyTabRef}
              type="button"
              role="tab"
              aria-selected={sdkTab === 'python'}
              onClick={() => setSdkTab('python')}
            >
              Python
            </button>
          </div>
          <button type="button" className="landing-btn landing-btn-ghost dx-copy" onClick={() => void copySnippet()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="landing-code">{activeSnippet}</pre>
      </RevealSection>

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
