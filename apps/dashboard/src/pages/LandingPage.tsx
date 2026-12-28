import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { getApiBaseUrl } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.js';
import { PaymentModeFlow } from './landing/PaymentModeFlow.js';
import { RoutingTopology3D } from './landing/RoutingTopology3D.js';
import { SatomotoFlowLogo } from './landing/SatomotoFlowLogo.js';
import { PAYMENT_MODES, type PaymentModeId } from './landing/paymentModes.js';
import { useCountUp, useInView, usePrefersReducedMotion } from './landing/hooks.js';
import './landing.css';

const NAV_COMPRESS_DISTANCE = 180;

function LandingNav({
  heroRef,
  burstTrigger,
  onPaymentConfirmed,
}: {
  heroRef: RefObject<HTMLElement | null>;
  burstTrigger: number;
  onPaymentConfirmed: () => void;
}) {
  const auth = useAuth();
  const navRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [onDark, setOnDark] = useState(true);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = Math.min(1, Math.max(0, window.scrollY / NAV_COMPRESS_DISTANCE));
      setProgress(Math.round(next * 100) / 100);
      const hero = heroRef.current;
      const navHeight = navRef.current?.offsetHeight ?? 0;
      setOnDark(hero ? hero.getBoundingClientRect().bottom > navHeight : false);
    };
    const onScroll = () => {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [heroRef]);

  return (
    <header
      ref={navRef}
      className={['landing-nav', onDark && 'is-on-dark', progress >= 1 && 'is-compact'].filter(Boolean).join(' ')}
      style={{ '--nav-progress': progress } as CSSProperties}
    >
      <Link to="/" className="landing-brand" aria-label="Satomoto Flow home">
        <SatomotoFlowLogo
          variant="conduit"
          size={34}
          theme={onDark ? 'dark' : 'light'}
          showWordmark={false}
          scrollProgress={progress}
          burstTrigger={burstTrigger}
          onPaymentConfirmed={onPaymentConfirmed}
          className="landing-mark"
        />
      </Link>
      <nav className="landing-nav-links" aria-label="Landing">
        <a className="landing-nav-link" href="#modes">
          Modes
        </a>
        <a className="landing-nav-link" href="#architecture">
          Architecture
        </a>
        <a className="landing-nav-link" href="#developers">
          Developers
        </a>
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
  );
}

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
  const reducedMotion = usePrefersReducedMotion();
  const heroRef = useRef<HTMLElement | null>(null);
  const [settleTick, setSettleTick] = useState(0);
  const [confirmedAt, setConfirmedAt] = useState<number | null>(null);
  const handlePaymentConfirmed = useCallback(() => setConfirmedAt(Date.now()), []);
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

  useEffect(() => {
    if (confirmedAt === null) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmedAt(null), 2400);
    return () => window.clearTimeout(timer);
  }, [confirmedAt]);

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
      <LandingNav heroRef={heroRef} burstTrigger={settleTick} onPaymentConfirmed={handlePaymentConfirmed} />

      <section className="landing-hero" ref={heroRef}>
        <div className="landing-hero-grid">
          <div className="landing-hero-inner">
            <div className="landing-hero-lockup">
              <SatomotoFlowLogo
                variant="conduit"
                size={88}
                theme="dark"
                showWordmark={false}
                burstTrigger={settleTick}
                onPaymentConfirmed={handlePaymentConfirmed}
                className="landing-hero-mark"
              />
            </div>
            <div className="hero-settle-demo">
              <button
                type="button"
                className="hero-settle-btn"
                onClick={() => setSettleTick((n) => n + 1)}
                aria-describedby="hero-settle-status"
              >
                <span aria-hidden="true">⚡</span> Preview confirmation
              </button>
              <span
                id="hero-settle-status"
                className={`hero-settle-status ${confirmedAt !== null ? 'is-confirmed' : ''}`.trim()}
                role="status"
              >
                {confirmedAt !== null ? 'Payment confirmed · 10,000 sats (illustrative)' : '$ ⇄ ₿ conduit idle'}
              </span>
            </div>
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
            <div id="pricing">
              <MetricCounters />
            </div>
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
        <p className="landing-lead">Satomoto Flow orchestrates invoices and proofs. Keys and coins stay with the merchant.</p>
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
        <div className="landing-footer-accent" aria-hidden="true" />
        <div className="landing-footer-inner">
          <div className="landing-footer-grid">
            <div className="landing-footer-brand-col">
              <SatomotoFlowLogo
                variant="conduit"
                size={44}
                theme="dark"
                showWordmark={false}
                onPaymentConfirmed={handlePaymentConfirmed}
              />
              <p className="landing-footer-summary">
                Non-custodial Bitcoin & Lightning payment infrastructure — merchant-direct settlement, zero custody.
              </p>
              <ul className="landing-footer-badges" aria-label="Protocol badges">
                <li>Bitcoin On-Chain</li>
                <li>Lightning</li>
                <li>Stablecoin-Ready</li>
                <li>Non-Custodial</li>
              </ul>
            </div>

            <nav className="landing-footer-col" aria-label="Platform">
              <h3>Platform</h3>
              <a href="#modes">Payment Modes</a>
              <a href="#architecture">Architecture</a>
              <a href="#pricing">Pricing</a>
              <Link to="/login">Merchant Dashboard</Link>
              <Link to="/register">Create Account</Link>
            </nav>

            <nav className="landing-footer-col" aria-label="Developers">
              <h3>Developers</h3>
              <a href="#developers">SDK Quickstart</a>
              <a href="#developers">TypeScript / JS SDK</a>
              <a href="#developers">Python SDK</a>
              <a href="#architecture">OpenAPI & Webhooks</a>
              <a href={`${apiBase}/v1/openapi.json`}>OpenAPI docs</a>
            </nav>

            <nav className="landing-footer-col" aria-label="Trust and architecture">
              <h3>Trust & Architecture</h3>
              <a href="#architecture">Zero-Custody Routing</a>
              <a href="#modes">Atomic 99.5% / 0.5% Split</a>
              <a href="#architecture">Per-Business Reconciliation</a>
            </nav>
          </div>

          <div className="landing-footer-bar">
            <span>© 2026 Satomoto Flow</span>
            <span>Keys stay on merchant-controlled infrastructure</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
