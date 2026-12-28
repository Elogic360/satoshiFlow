import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import './SatomotoFlowLogo.css';

export type SatomotoFlowLogoTheme = 'dark' | 'light';

export interface SatomotoFlowLogoProps {
  size?: number;
  theme?: SatomotoFlowLogoTheme;
  /** Defaults to false — mark-only lockup. */
  showWordmark?: boolean;
  className?: string;
  style?: CSSProperties;
  onPaymentConfirmed?: () => void;
}

const DOLLAR_PATH =
  'M57 42 C57 33 50 28 42 28 C32 28 26 34 26 42 C26 50 33 54 42 58 C51 62 58 66 58 76 C58 86 51 92 42 92 C34 92 27 87 27 78';
const BITCOIN_PATH =
  'M78 32 L96 32 C106 32 110 38 110 46 C110 54 106 60 96 60 L78 60 M78 60 L98 60 C110 60 114 67 114 78 C114 89 110 96 98 96 L78 96 M86 22 L86 32 M94 22 L94 32 M86 96 L86 106 M94 96 L94 106';
const CONDUIT_PATH = 'M34 16 L34 98 C34 114 90 114 90 98 L90 26';
const CONDUIT_LENGTH = 219.88;
const MARK_FIT = 'translate(64 64) scale(0.88) translate(-71 -63)';

const THEME = {
  dark: {
    ground: '#090C11',
    dollar: '#34D399',
    bitcoin: '#FFB84D',
    stops: [
      ['0', '#10B981'],
      ['0.28', '#34D399'],
      ['0.50', '#22D3EE'],
      ['0.72', '#FFB84D'],
      ['1', '#F7931A'],
    ],
  },
  light: {
    ground: '#FFFFFF',
    dollar: '#059669',
    bitcoin: '#D97706',
    stops: [
      ['0', '#059669'],
      ['0.30', '#10B981'],
      ['0.50', '#0891B2'],
      ['0.72', '#F7931A'],
      ['1', '#D97706'],
    ],
  },
} as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export function SatomotoFlowLogo({
  size = 32,
  theme = 'dark',
  showWordmark = false,
  className,
  style,
  onPaymentConfirmed,
}: SatomotoFlowLogoProps) {
  const reducedMotion = usePrefersReducedMotion();
  const reactId = useId().replace(/:/g, '');
  const gradId = `checkout-conduit-${reactId}`;
  const palette = THEME[theme];
  const [hover, setHover] = useState({ x: 0, y: 0, active: false });
  const [bursting, setBursting] = useState(false);
  const burstTimerRef = useRef<number | null>(null);

  const fireBurst = useCallback(() => {
    if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
    setBursting(true);
    onPaymentConfirmed?.();
    burstTimerRef.current = window.setTimeout(() => {
      setBursting(false);
      burstTimerRef.current = null;
    }, reducedMotion ? 350 : 950);
  }, [onPaymentConfirmed, reducedMotion]);

  useEffect(
    () => () => {
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
    },
    [],
  );

  const onMove = useCallback((e: ReactPointerEvent<HTMLSpanElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setHover({
      x: clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1),
      y: clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1),
      active: true,
    });
  }, []);

  const tiltX = reducedMotion ? 0 : hover.y * -8;
  const tiltY = reducedMotion ? 0 : hover.x * 10;
  const pulsePlaying = !reducedMotion;

  return (
    <span
      className={['satomoto-logo', bursting ? 'is-bursting' : '', className].filter(Boolean).join(' ')}
      data-mark-only={showWordmark ? 'false' : 'true'}
      data-theme={theme}
      onPointerMove={onMove}
      onPointerLeave={() => setHover({ x: 0, y: 0, active: false })}
      onClick={fireBurst}
      style={{ display: 'inline-flex', alignItems: 'center', ...style }}
    >
      <svg
        className="satomoto-mark"
        viewBox="0 0 128 128"
        width={size}
        height={size}
        role="img"
        aria-label="Satomoto Flow"
        style={{
          width: size,
          height: size,
          display: 'block',
          cursor: 'pointer',
          borderRadius: size * 0.17,
          transform: `perspective(420px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`,
          transition: reducedMotion ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="108" y2="0">
            {palette.stops.map(([offset, color]) => (
              <stop key={offset} offset={offset} stopColor={color} />
            ))}
          </linearGradient>
        </defs>
        <rect width="128" height="128" rx="22" fill={palette.ground} />
        <g transform={MARK_FIT} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <g transform="translate(-8 -6)">
            <path d={DOLLAR_PATH} stroke={palette.dollar} strokeWidth="6.5" />
          </g>
          <g transform="translate(12 -6)">
            <path d={BITCOIN_PATH} stroke={palette.bitcoin} strokeWidth="6.5" />
          </g>
          <path d={CONDUIT_PATH} stroke={`url(#${gradId})`} strokeWidth="6.5" pathLength={CONDUIT_LENGTH} />
          <path
            className={pulsePlaying ? 'satomoto-conduit-pulse satomoto-conduit-pulse-glow' : undefined}
            d={CONDUIT_PATH}
            stroke="#67E8F9"
            strokeWidth="7.2"
            strokeOpacity={pulsePlaying ? 0.85 : 0}
            pathLength={CONDUIT_LENGTH}
            strokeDasharray={`32 ${CONDUIT_LENGTH}`}
            strokeDashoffset={32}
          />
          <path
            className={pulsePlaying ? 'satomoto-conduit-pulse satomoto-conduit-pulse-core' : undefined}
            d={CONDUIT_PATH}
            stroke="#ECFEFF"
            strokeWidth="3.6"
            strokeOpacity={pulsePlaying ? 1 : 0}
            pathLength={CONDUIT_LENGTH}
            strokeDasharray={`32 ${CONDUIT_LENGTH}`}
            strokeDashoffset={32}
          />
        </g>
      </svg>
      {showWordmark ? (
        <span className="satomoto-wordmark" aria-hidden="true">
          Satomoto Flow
        </span>
      ) : null}
    </span>
  );
}
