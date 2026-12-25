export function SubscriptionStatusBadge({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const tone =
    normalized === 'ACTIVE' || normalized === 'TRIALING'
      ? 'good'
      : normalized === 'PAST_DUE'
        ? 'warn'
        : normalized === 'PAUSED'
          ? 'detected'
          : 'bad';
  return (
    <span className={`live-badge live-badge--${tone}`} data-status={normalized}>
      {normalized.replace(/_/g, ' ')}
    </span>
  );
}