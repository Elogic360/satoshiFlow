/** Format integer sats with grouping, no decimals. */
export function formatSats(sats: string | bigint | number): string {
  const value = typeof sats === 'bigint' ? sats : BigInt(String(sats));
  return value.toLocaleString('en-US');
}

/** Convert fee basis points to a human percent (50 → "0.5%"). */
export function formatFeeBps(bps: number): string {
  if (bps % 100 === 0) {
    return `${bps / 100}%`;
  }
  return `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

export function formatFiatMinor(minor: string, currency: string | null): string | null {
  if (!currency || minor.length === 0) {
    return null;
  }
  const digits = currency === 'JPY' ? 0 : 2;
  const amount = Number(minor) / 10 ** digits;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(digits)} ${currency}`;
  }
}

export function shortenToken(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 3) {
    return value;
  }
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  document.body.removeChild(area);
  return Promise.resolve();
}