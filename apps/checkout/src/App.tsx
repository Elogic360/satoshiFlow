import { useMemo, useState } from 'react';
import type { PublicCheckoutView } from '@satoshiflow/sdk-js';
import { useCheckoutSession } from './hooks/useCheckoutSession.js';
import { CheckoutShell } from './components/CheckoutShell.js';
import { AmountBreakdown } from './components/AmountBreakdown.js';
import { StatusBadges } from './components/StatusBadges.js';
import { ExpiryCountdown } from './components/ExpiryCountdown.js';
import { TerminalState } from './components/TerminalState.js';
import { LightningPanel } from './components/LightningPanel.js';
import { BitcoinPanel } from './components/BitcoinPanel.js';
import { resolveTerminalKind } from './lib/terminal.js';

export type PaymentTab = 'lightning' | 'bitcoin';

export function resolveCheckoutToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('token');
  if (fromQuery && fromQuery.length > 0) {
    return fromQuery;
  }
  const pathMatch = window.location.pathname.match(/\/(?:c|pay)\/([^/]+)/);
  if (pathMatch?.[1]) {
    return decodeURIComponent(pathMatch[1]);
  }
  const hashMatch = window.location.hash.match(/#\/(?:c|pay)\/([^/]+)/);
  if (hashMatch?.[1]) {
    return decodeURIComponent(hashMatch[1]);
  }
  return null;
}

function resolveActiveTab(checkout: PublicCheckoutView | null, tab: PaymentTab): PaymentTab {
  if (!checkout) {
    return tab;
  }
  if (checkout.orchestration === 'ONCHAIN') {
    return 'bitcoin';
  }
  if (checkout.orchestration === 'LIGHTNING') {
    return 'lightning';
  }
  return tab;
}

export function App() {
  const token = useMemo(() => resolveCheckoutToken(), []);
  const { checkout, loading, error, connectionState } = useCheckoutSession(token);
  const [tab, setTab] = useState<PaymentTab>('lightning');

  const terminal = checkout ? resolveTerminalKind(checkout) : null;
  const showLightning =
    checkout && (checkout.orchestration === 'LIGHTNING' || checkout.orchestration === 'BOTH');
  const showBitcoin =
    checkout && (checkout.orchestration === 'ONCHAIN' || checkout.orchestration === 'BOTH');

  const activeTab = resolveActiveTab(checkout, tab);

  if (!token) {
    return (
      <CheckoutShell connectionState="closed" paymentId={null}>
        <p className="state-message">Missing checkout token. Open a link with ?token=… or /c/:token.</p>
      </CheckoutShell>
    );
  }

  if (loading && !checkout) {
    return (
      <CheckoutShell connectionState={connectionState} paymentId={token}>
        <p className="state-message">Loading checkout…</p>
      </CheckoutShell>
    );
  }

  if (error && !checkout) {
    return (
      <CheckoutShell connectionState={connectionState} paymentId={token}>
        <p className="state-message state-message--error">{error}</p>
      </CheckoutShell>
    );
  }

  if (!checkout) {
    return (
      <CheckoutShell connectionState={connectionState} paymentId={token}>
        <p className="state-message">Checkout unavailable.</p>
      </CheckoutShell>
    );
  }

  const hidePaymentPanels =
    terminal !== null &&
    terminal !== 'FEE_PENDING' &&
    (terminal === 'PAID' ||
      terminal === 'EXPIRED' ||
      terminal === 'CANCELLED' ||
      terminal === 'UNDERPAID' ||
      terminal === 'OVERPAID');

  return (
    <CheckoutShell connectionState={connectionState} paymentId={checkout.id}>
      <div className="checkout-status-row">
        <span className={`main-status main-status--${checkout.status.toLowerCase()}`}>
          {checkout.status.replace(/_/g, ' ')}
        </span>
        <ExpiryCountdown expiresAt={checkout.expires_at} />
      </div>

      <AmountBreakdown checkout={checkout} />
      <StatusBadges checkout={checkout} />

      {terminal ? <TerminalState kind={terminal} checkout={checkout} /> : null}

      {!hidePaymentPanels ? (
        <>
          {showLightning && showBitcoin ? (
            <div className="tab-row tab-row--rails" data-testid="rail-tabs">
              <button
                type="button"
                className={`tab-btn ${activeTab === 'lightning' ? 'tab-btn--active tab-btn--lightning' : ''}`}
                onClick={() => setTab('lightning')}
              >
                Lightning
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'bitcoin' ? 'tab-btn--active tab-btn--bitcoin' : ''}`}
                onClick={() => setTab('bitcoin')}
              >
                Bitcoin on-chain
              </button>
            </div>
          ) : null}

          {activeTab === 'lightning' && showLightning ? <LightningPanel checkout={checkout} /> : null}
          {activeTab === 'bitcoin' && showBitcoin ? <BitcoinPanel checkout={checkout} /> : null}
        </>
      ) : null}
    </CheckoutShell>
  );
}
