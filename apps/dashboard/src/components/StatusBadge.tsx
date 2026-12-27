type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: 'badge-neutral',
  success: 'badge-success',
  warning: 'badge-warning',
  danger: 'badge-danger',
  info: 'badge-info',
};

function toneForStatus(status: string): BadgeTone {
  const upper = status.toUpperCase();
  if (
    upper === 'PAID' ||
    upper === 'ACCOUNTED' ||
    upper === 'SUCCESS' ||
    upper === 'ACTIVE' ||
    upper === 'COMPLETED' ||
    upper === 'CREDIT' ||
    upper === 'CLEAN'
  ) {
    return 'success';
  }
  if (
    upper === 'OPEN' ||
    upper === 'INVOICED' ||
    upper === 'OBLIGATION' ||
    upper === 'PENDING' ||
    upper === 'PAST_DUE' ||
    upper === 'TRIALING'
  ) {
    return 'warning';
  }
  if (
    upper === 'FAILED' ||
    upper === 'EXPIRED' ||
    upper === 'UNDERPAID' ||
    upper === 'DEAD_LETTER' ||
    upper === 'CANCELLED' ||
    upper === 'REVOKED' ||
    upper === 'DEBIT' ||
    upper === 'DISCREPANCIES_FOUND'
  ) {
    return 'danger';
  }
  if (
    upper === 'CONFIRMING' ||
    upper === 'PAYMENT_DETECTED' ||
    upper === 'PARTIALLY_PAID' ||
    upper === 'PAUSED'
  ) {
    return 'info';
  }
  return 'neutral';
}

export function StatusBadge(props: { label: string; tone?: BadgeTone }) {
  const tone = props.tone ?? toneForStatus(props.label);
  return <span className={`status-badge ${TONE_CLASS[tone]}`}>{props.label}</span>;
}

const badgeStyles = `
.status-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 9999px;
  padding: 0.125rem 0.5rem;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  border: 1px solid transparent;
}
.badge-neutral { background: #1e293b; color: #cbd5e1; border-color: #334155; }
.badge-success { background: rgb(16 185 129 / 0.15); color: #34d399; border-color: rgb(16 185 129 / 0.35); }
.badge-warning { background: rgb(245 158 11 / 0.15); color: #fbbf24; border-color: rgb(245 158 11 / 0.35); }
.badge-danger { background: rgb(239 68 68 / 0.15); color: #f87171; border-color: rgb(239 68 68 / 0.35); }
.badge-info { background: rgb(56 189 248 / 0.12); color: #7dd3fc; border-color: rgb(56 189 248 / 0.35); }
`;

let injected = false;
export function ensureBadgeStyles(): void {
  if (injected || typeof document === 'undefined') {
    return;
  }
  const style = document.createElement('style');
  style.textContent = badgeStyles;
  document.head.append(style);
  injected = true;
}