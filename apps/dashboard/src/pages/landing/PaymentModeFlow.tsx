import { useEffect, useId, useMemo, useState } from 'react';
import type { PaymentMode } from './paymentModes.js';
import { usePrefersReducedMotion } from './hooks.js';

interface Point {
  x: number;
  y: number;
}

const LAYOUT: Record<string, Point> = {
  customer: { x: 56, y: 118 },
  wallet: { x: 56, y: 118 },
  caller: { x: 56, y: 118 },
  stable: { x: 56, y: 118 },
  route: { x: 220, y: 118 },
  nwc: { x: 220, y: 118 },
  plan: { x: 220, y: 118 },
  l402: { x: 220, y: 118 },
  rail: { x: 220, y: 118 },
  merchant: { x: 390, y: 58 },
  fee: { x: 390, y: 178 },
};

function pointFor(id: string): Point {
  return LAYOUT[id] ?? { x: 220, y: 118 };
}

function kindClass(kind: PaymentMode['nodes'][number]['kind']): string {
  switch (kind) {
    case 'fiat':
      return 'flow-node fiat';
    case 'merchant':
      return 'flow-node merchant';
    case 'fee':
      return 'flow-node fee';
    case 'rail':
      return 'flow-node rail';
    default:
      return 'flow-node route';
  }
}

function glyphFor(kind: PaymentMode['nodes'][number]['kind']): string {
  if (kind === 'fiat') {
    return '$';
  }
  if (kind === 'merchant' || kind === 'fee') {
    return '₿';
  }
  if (kind === 'rail') {
    return '$';
  }
  return '⚡';
}

interface PaymentModeFlowProps {
  mode: PaymentMode;
}

export function PaymentModeFlow({ mode }: PaymentModeFlowProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [tick, setTick] = useState(0);
  const gradientId = useId().replace(/:/g, '');

  useEffect(() => {
    if (reducedMotion) {
      return;
    }
    const id = window.setInterval(() => setTick((value) => value + 1), 40);
    return () => window.clearInterval(id);
  }, [mode.id, reducedMotion]);

  const paths = useMemo(() => {
    return mode.edges.map((edge) => {
      const from = pointFor(edge.from);
      const to = pointFor(edge.to);
      const midX = (from.x + to.x) / 2;
      const midY = (from.y + to.y) / 2 + (edge.to === 'fee' ? 28 : edge.to === 'merchant' ? -28 : 0);
      const d = `M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`;
      return {
        key: `${edge.from}-${edge.to}-${edge.label}`,
        label: edge.label,
        primary: Boolean(edge.primary),
        toId: edge.to,
        from,
        to,
        d,
      };
    });
  }, [mode.edges]);

  return (
    <div className="mode-flow" data-mode={mode.id}>
      <svg className="mode-flow-svg" viewBox="0 0 460 236" role="img" aria-label={`${mode.title} payment flow`}>
        <defs>
          <linearGradient id={`flow-grad-${gradientId}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.35" />
            <stop offset="55%" stopColor="#f7931a" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#f7931a" stopOpacity="0.95" />
          </linearGradient>
          <filter id={`glow-${gradientId}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect x="12" y="12" width="436" height="212" rx="18" className="mode-flow-panel" />

        <text x="34" y="48" className="mode-flow-watermark">
          $
        </text>
        <text x="400" y="210" className="mode-flow-watermark btc">
          ₿
        </text>

        {paths.map((path) => (
          <g key={path.key}>
            <path
              d={path.d}
              className={path.primary ? 'flow-edge primary' : 'flow-edge'}
              stroke={`url(#flow-grad-${gradientId})`}
              filter={path.primary ? `url(#glow-${gradientId})` : undefined}
            />
            {!reducedMotion && (
              <circle r={path.primary ? 4.5 : 3.2} className={path.primary ? 'flow-packet primary' : 'flow-packet'}>
                <animateMotion
                  dur={path.primary ? '2.4s' : '3.2s'}
                  repeatCount="indefinite"
                  path={path.d}
                  keyPoints="0;1"
                  keyTimes="0;1"
                />
              </circle>
            )}
            <text
              x={(path.from.x + path.to.x) / 2}
              y={
                (path.from.y + path.to.y) / 2 +
                (path.toId === 'fee' ? 36 : path.toId === 'merchant' ? -36 : -14)
              }
              className="flow-edge-label"
            >
              {path.label}
            </text>
          </g>
        ))}

        {mode.nodes.map((node) => {
          const pos = pointFor(node.id);
          return (
            <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`} className={kindClass(node.kind)}>
              <circle r="28" className="flow-node-disc" />
              <circle r="28" className="flow-node-ring" />
              <text className="flow-node-glyph">{glyphFor(node.kind)}</text>
              <text className="flow-node-label" y="46">
                {node.label}
              </text>
            </g>
          );
        })}

        <g opacity={reducedMotion ? 1 : 0.72 + Math.sin(tick / 18) * 0.12}>
          <rect x="148" y="8" width="164" height="22" rx="11" className="flow-bridge-chip" />
          <text x="230" y="23" className="flow-bridge-text">
            $ → atomic route → ₿
          </text>
        </g>
      </svg>

      <div className="mode-math" aria-live="polite">
        <div className="mode-math-row">
          <span>Fiat</span>
          <strong>{mode.fiatLabel}</strong>
        </div>
        <div className="mode-math-row">
          <span>Crypto</span>
          <strong>{mode.cryptoLabel}</strong>
        </div>
        <div className="mode-math-row">
          <span>Merchant</span>
          <strong>{mode.merchantShare}</strong>
        </div>
        <div className="mode-math-row">
          <span>Fee</span>
          <strong>{mode.feeShare}</strong>
        </div>
        <p className="mode-math-formula">{mode.splitMath}</p>
        <p className="mode-math-guarantee">{mode.guarantee}</p>
      </div>
    </div>
  );
}
