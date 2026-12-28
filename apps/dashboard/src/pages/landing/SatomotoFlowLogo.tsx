import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { usePrefersReducedMotion } from './hooks.js';
import './SatomotoFlowLogo.css';

/** Motion concept variants. Conduit is the finalized Electric Lightning Conduit mark. */
export type SatomotoFlowLogoVariant = 'dual-rail' | 'polarity' | 'conduit';
export type SatomotoFlowLogoTheme = 'dark' | 'light';

export interface SatomotoFlowLogoProps {
  /** Motion concept variant. Defaults to 'conduit' (approved Lightning Conduit mark). */
  variant?: SatomotoFlowLogoVariant;
  /** Icon mark size in CSS pixels. Defaults to 40. */
  size?: number;
  /** Surface theme. Defaults to 'dark'. */
  theme?: SatomotoFlowLogoTheme;
  /**
   * Render the "Satomoto Flow" wordmark beside the animated mark.
   * Defaults to false — mark-only is the brand lockup across all surfaces.
   */
  showWordmark?: boolean;
  /** Hero-to-navbar scroll morph progress (0 = hero, 1 = compact navbar). Defaults to 0. */
  scrollProgress?: number;
  /** Incrementing number to programmatically fire the payment-confirmed burst state. */
  burstTrigger?: number;
  /** Fired whenever a payment-confirmed burst is triggered (by click or burstTrigger). */
  onPaymentConfirmed?: () => void;
  /** Override OS prefers-reduced-motion. Defaults to OS setting when omitted. */
  reducedMotion?: boolean;
  /** Animation playback speed multiplier. Defaults to 1. */
  speed?: number;
  /** Pause/resume idle kinetic motion. Defaults to true. */
  playing?: boolean;
  /** Optional wrapper className (e.g. "landing-brand"). */
  className?: string;
  /** Optional wrapper inline styles. */
  style?: CSSProperties;
  /** Heavier stroke for tiny favicon-scale marks. Defaults to false. */
  faviconStroke?: boolean;
}

/** Exact Figma brand-spec geometry (viewBox 0 0 128 128). */
export const MARK_VIEWBOX = '0 0 128 128';
export const MARK_FIT = 'translate(64 64) scale(0.88) translate(-71 -63)';
export const MARK_FIT_FAVICON = 'translate(64 64) scale(0.90) translate(-71 -63)';
export const DOLLAR_PATH =
  'M57 42 C57 33 50 28 42 28 C32 28 26 34 26 42 C26 50 33 54 42 58 C51 62 58 66 58 76 C58 86 51 92 42 92 C34 92 27 87 27 78';
export const BITCOIN_PATH =
  'M78 32 L96 32 C106 32 110 38 110 46 C110 54 106 60 96 60 L78 60 M78 60 L98 60 C110 60 114 67 114 78 C114 89 110 96 98 96 L78 96 M86 22 L86 32 M94 22 L94 32 M86 96 L86 106 M94 96 L94 106';
export const CONDUIT_PATH = 'M34 16 L34 98 C34 114 90 114 90 98 L90 26';
export const CONDUIT_LENGTH = 219.88;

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
    wordmark: '#f8fafc',
    wordmarkAccent: '#f7931a',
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
    wordmark: '#0f172a',
    wordmarkAccent: '#d97706',
  },
} as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function SatomotoFlowLogo({
  variant = 'conduit',
  size = 40,
  theme = 'dark',
  showWordmark = false,
  scrollProgress = 0,
  burstTrigger = 0,
  onPaymentConfirmed,
  reducedMotion: reducedMotionProp,
  speed = 1,
  playing = true,
  className,
  style,
  faviconStroke = false,
}: SatomotoFlowLogoProps) {
  const systemReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? systemReduced;
  const clampedScroll = clamp(scrollProgress, 0, 1);
  const reactId = useId().replace(/:/g, '');
  const gradId = `conduit-grad-${reactId}`;
  const palette = THEME[theme];
  const strokeW = faviconStroke ? 9.5 : 6.5;
  const fit = faviconStroke ? MARK_FIT_FAVICON : MARK_FIT;

  const [hover, setHover] = useState({ x: 0, y: 0, active: false });
  const [bursting, setBursting] = useState(false);
  const burstTimerRef = useRef<number | null>(null);
  const onConfirmedRef = useRef(onPaymentConfirmed);
  const lastTriggerRef = useRef(0);

  useEffect(() => {
    onConfirmedRef.current = onPaymentConfirmed;
  }, [onPaymentConfirmed]);

  const fireBurst = useCallback(() => {
    if (burstTimerRef.current !== null) {
      window.clearTimeout(burstTimerRef.current);
    }
    setBursting(true);
    onConfirmedRef.current?.();
    burstTimerRef.current = window.setTimeout(() => {
      setBursting(false);
      burstTimerRef.current = null;
    }, reducedMotion ? 350 : 950);
  }, [reducedMotion]);

  useEffect(() => {
    if (burstTrigger > 0 && burstTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = burstTrigger;
      fireBurst();
    }
  }, [burstTrigger, fireBurst]);

  useEffect(
    () => () => {
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
      }
    },
    [],
  );

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLSpanElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setHover({ x: clamp(nx, -1, 1), y: clamp(ny, -1, 1), active: true });
  }, []);

  const handlePointerLeave = useCallback(() => {
    setHover({ x: 0, y: 0, active: false });
  }, []);

  const wordmarkFontSize = Math.max(15, Math.round(size * lerp(0.5, 0.45, clampedScroll)));
  const tiltX = reducedMotion ? 0 : hover.y * -8;
  const tiltY = reducedMotion ? 0 : hover.x * 10;
  const scrollScale = lerp(1, 0.92, clampedScroll);
  const pulseDuration = `${Math.max(0.8, 3 / Math.max(0.25, speed))}s`;
  const pulsePlaying = playing && !reducedMotion;

  return (
    <span
      className={['satomoto-logo', bursting ? 'is-bursting' : '', className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-theme={theme}
      data-mark-only={showWordmark ? 'false' : 'true'}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={fireBurst}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: Math.round(size * 0.28),
        ...style,
      }}
    >
      <svg
        className="satomoto-mark"
        viewBox={MARK_VIEWBOX}
        width={size}
        height={size}
        role="img"
        aria-label="Satomoto Flow"
        style={{
          width: size,
          height: size,
          display: 'block',
          flexShrink: 0,
          cursor: 'pointer',
          borderRadius: size * 0.17,
          transform: `perspective(420px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(${scrollScale})`,
          transition: reducedMotion
            ? 'none'
            : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), filter 0.28s ease',
          filter: bursting
            ? 'drop-shadow(0 0 12px rgba(103,232,249,0.55)) drop-shadow(0 0 18px rgba(16,185,129,0.35))'
            : hover.active
              ? 'drop-shadow(0 6px 16px rgba(247,147,26,0.22))'
              : undefined,
          ['--conduit-pulse-duration' as string]: pulseDuration,
        }}
      >
        <defs>
          <linearGradient
            id={gradId}
            gradientUnits="userSpaceOnUse"
            x1="20"
            y1="0"
            x2="108"
            y2="0"
          >
            {palette.stops.map(([offset, color]) => (
              <stop key={offset} offset={offset} stopColor={color} />
            ))}
          </linearGradient>
        </defs>
        <rect width="128" height="128" rx="22" fill={palette.ground} />
        <g transform={fit} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <g transform="translate(-8 -6)">
            <path d={DOLLAR_PATH} stroke={palette.dollar} strokeWidth={strokeW} />
          </g>
          <g transform="translate(12 -6)">
            <path d={BITCOIN_PATH} stroke={palette.bitcoin} strokeWidth={strokeW} />
          </g>
          <path
            d={CONDUIT_PATH}
            stroke={`url(#${gradId})`}
            strokeWidth={strokeW}
            pathLength={CONDUIT_LENGTH}
          />
          <path
            className={pulsePlaying ? 'satomoto-conduit-pulse satomoto-conduit-pulse-glow' : undefined}
            d={CONDUIT_PATH}
            stroke="#67E8F9"
            strokeWidth={7.2}
            strokeOpacity={pulsePlaying ? 0.85 : 0}
            pathLength={CONDUIT_LENGTH}
            strokeDasharray={`32 ${CONDUIT_LENGTH}`}
            strokeDashoffset={32}
          />
          <path
            className={pulsePlaying ? 'satomoto-conduit-pulse satomoto-conduit-pulse-core' : undefined}
            d={CONDUIT_PATH}
            stroke="#ECFEFF"
            strokeWidth={3.6}
            strokeOpacity={pulsePlaying ? 1 : 0}
            pathLength={CONDUIT_LENGTH}
            strokeDasharray={`32 ${CONDUIT_LENGTH}`}
            strokeDashoffset={32}
          />
          {bursting ? (
            <circle
              className="satomoto-burst-ring"
              cx="71"
              cy="63"
              r="48"
              stroke="#67E8F9"
              strokeWidth="3"
              fill="none"
              opacity="0.9"
            />
          ) : null}
        </g>
      </svg>
      {showWordmark ? (
        <span
          className="satomoto-wordmark"
          aria-hidden="true"
          style={{
            fontFamily: 'Fraunces, Georgia, serif',
            fontWeight: 700,
            fontSize: wordmarkFontSize,
            letterSpacing: '-0.02em',
            lineHeight: 1.05,
            color: palette.wordmark,
            whiteSpace: 'nowrap',
            transition: 'color 0.25s ease',
          }}
        >
          Satomoto <span style={{ color: palette.wordmarkAccent }}>Flow</span>
        </span>
      ) : null}
    </span>
  );
}

export default SatomotoFlowLogo;
