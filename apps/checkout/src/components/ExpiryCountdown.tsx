import { useEffect, useState } from 'react';

export interface ExpiryCountdownProps {
  expiresAt: string | null;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) {
    return 'Expired';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export function ExpiryCountdown({ expiresAt }: ExpiryCountdownProps) {
  const [remaining, setRemaining] = useState<string | null>(null);

  useEffect(() => {
    if (!expiresAt) {
      setRemaining(null);
      return undefined;
    }
    const target = new Date(expiresAt).getTime();
    const tick = () => {
      setRemaining(formatRemaining(target - Date.now()));
    };
    tick();
    const id = setInterval(tick, 1_000);
    return () => clearInterval(id);
  }, [expiresAt]);

  if (!expiresAt || !remaining) {
    return null;
  }

  const expired = remaining === 'Expired';

  return (
    <div
      className={`expiry-countdown ${expired ? 'expiry-countdown--expired' : ''}`}
      data-testid="expiry-countdown"
    >
      <span className="expiry-countdown__label">{expired ? 'Quote expired' : 'Expires in'}</span>
      <span className="expiry-countdown__value font-mono">{remaining}</span>
    </div>
  );
}