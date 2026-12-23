import type { ReactNode } from 'react';
import type { SseConnectionState } from '../hooks/useCheckoutSession.js';

export interface CheckoutShellProps {
  children: ReactNode;
  connectionState: SseConnectionState;
  paymentId: string | null;
}

function connectionLabel(state: SseConnectionState): string {
  switch (state) {
    case 'live':
      return 'Live updates';
    case 'connecting':
      return 'Connecting…';
    case 'reconnecting':
      return 'Reconnecting…';
    case 'closed':
    default:
      return 'Offline';
  }
}

export function CheckoutShell({ children, connectionState, paymentId }: CheckoutShellProps) {
  const live = connectionState === 'live';

  return (
    <div className="checkout-page">
      <header className="checkout-brand">
        <div className="brand-mark" aria-hidden>
          ₿
        </div>
        <div className="brand-text">
          Satoshi<span className="brand-accent">Flow</span> Pay
        </div>
        <div
          className={`connection-pill ${live ? 'connection-pill--live' : ''}`}
          data-testid="connection-pill"
        >
          <span className={`connection-dot ${live ? 'connection-dot--live' : ''}`} />
          {connectionLabel(connectionState)}
        </div>
      </header>

      <main className="checkout-card">
        {paymentId ? (
          <p className="checkout-meta font-mono" data-testid="checkout-id">
            Payment {paymentId}
          </p>
        ) : null}
        {children}
      </main>

      <footer className="checkout-footer">
        <span>Non-custodial hosted checkout · SatoshiFlow</span>
      </footer>
    </div>
  );
}