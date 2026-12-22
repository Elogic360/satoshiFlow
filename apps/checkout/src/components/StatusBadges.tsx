import type { PublicCheckoutView } from '@satoshiflow/sdk-js';

export interface StatusBadgesProps {
  checkout: PublicCheckoutView;
}

function badgeClass(tone: 'neutral' | 'ok' | 'warn' | 'err'): string {
  return `status-pill status-pill--${tone}`;
}

function toneForStatus(status: string): 'neutral' | 'ok' | 'warn' | 'err' {
  if (['SETTLED', 'PAID', 'CONFIRMED', 'NOT_APPLICABLE'].includes(status)) {
    return 'ok';
  }
  if (['PENDING', 'UNPAID', 'FEE_OBLIGATION_RECORDED', 'INSTR_ISSUED'].includes(status)) {
    return 'warn';
  }
  if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(status)) {
    return 'err';
  }
  return 'neutral';
}

export function StatusBadges({ checkout }: StatusBadgesProps) {
  const merchantTone = toneForStatus(checkout.merchant_payment_status);
  const feeTone = toneForStatus(checkout.fee_payment_status);
  const settlementTone = toneForStatus(checkout.settlement_status);

  return (
    <div className="status-badges" data-testid="status-badges">
      <div className={badgeClass(merchantTone)}>
        <span className="status-pill__label">Merchant payment</span>
        <span className="status-pill__value">{checkout.merchant_payment_status}</span>
      </div>
      <div className={badgeClass(feeTone)}>
        <span className="status-pill__label">Platform fee</span>
        <span className="status-pill__value">{checkout.fee_payment_status}</span>
      </div>
      <div className={badgeClass(settlementTone)}>
        <span className="status-pill__label">Settlement</span>
        <span className="status-pill__value">{checkout.settlement_status}</span>
      </div>
    </div>
  );
}