import { useCallback, useEffect, useRef, type CSSProperties, type PointerEvent } from 'react';
import { usePrefersReducedMotion } from './hooks.js';

export type SatomotoFlowLogoVariant = 'dual-rail' | 'polarity' | 'conduit';
export type SatomotoFlowLogoTheme = 'dark' | 'light';

export interface SatomotoFlowLogoProps {
  /** Motion concept variant. Defaults to 'conduit' (approved Lightning Conduit mark). */
  variant?: SatomotoFlowLogoVariant;
  /** Icon mark size in CSS pixels. Defaults to 40. */
  size?: number;
  /** Surface theme aligned with apps/dashboard/src/pages/landing.css. Defaults to 'dark'. */
  theme?: SatomotoFlowLogoTheme;
  /** Render the "Satomoto Flow" wordmark beside the animated mark. Defaults to true. */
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
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawDollarGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string,
  lineWidth: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(0, -14.5);
  ctx.lineTo(0, 14.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(7.2, -7.2);
  ctx.bezierCurveTo(6.6, -11.4, -6.8, -11.6, -7.2, -5.8);
  ctx.bezierCurveTo(-7.6, -0.4, 7.6, 0.4, 7.2, 5.8);
  ctx.bezierCurveTo(6.8, 11.6, -6.6, 11.4, -7.2, 7.2);
  ctx.stroke();
  ctx.restore();
}

function drawBitcoinGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string,
  lineWidth: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(-2.8, -14.2);
  ctx.lineTo(-2.8, 14.2);
  ctx.moveTo(1.8, -14.2);
  ctx.lineTo(1.8, -10.5);
  ctx.moveTo(1.8, 10.5);
  ctx.lineTo(1.8, 14.2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-6.2, -10.4);
  ctx.lineTo(2.4, -10.4);
  ctx.bezierCurveTo(8.8, -10.4, 8.8, -0.4, 2.0, -0.4);
  ctx.lineTo(-6.2, -0.4);
  ctx.moveTo(-6.2, -0.4);
  ctx.lineTo(3.2, -0.4);
  ctx.bezierCurveTo(10.0, -0.4, 10.0, 10.4, 2.6, 10.4);
  ctx.lineTo(-6.2, 10.4);
  ctx.moveTo(-5.2, -10.4);
  ctx.lineTo(-5.2, 10.4);
  ctx.stroke();
  ctx.restore();
}

interface DrawParams {
  ctx: CanvasRenderingContext2D;
  size: number;
  time: number;
  theme: SatomotoFlowLogoTheme;
  hoverX: number;
  hoverY: number;
  hoverAmt: number;
  scroll: number;
  burst: number;
}

function drawDualRailMark(p: DrawParams): void {
  const { ctx, size, time, theme, hoverX, hoverY, hoverAmt, scroll, burst } = p;
  const cx = size / 2;
  const cy = size / 2;
  const unit = size / 100;
  const isDark = theme === 'dark';

  const badgeBg = isDark ? '#0f172a' : '#ffffff';
  const badgeBg2 = isDark ? '#1e293b' : '#eef2f7';
  const borderCol = isDark ? 'rgba(148,163,184,0.24)' : 'rgba(15,23,42,0.14)';
  const dollarCol = isDark ? '#e2e8f0' : '#0f172a';
  const btcCol = '#f7931a';
  const btcHi = '#f6c56b';
  const railFiat = isDark ? 'rgba(226,232,240,0.42)' : 'rgba(15,23,42,0.28)';
  const railBtc = 'rgba(247,147,26,0.72)';
  const emerald = '#10b981';

  const burstEase = burst > 0 ? Math.sin(burst * Math.PI) : 0;
  const burstRing = burst > 0 ? easeOutCubic(burst) : 0;

  ctx.save();
  ctx.translate(cx, cy);

  const badgeR = lerp(42, 44, scroll) * unit;
  const rad = lerp(22, 18, scroll) * unit;
  const grad = ctx.createLinearGradient(-badgeR, -badgeR, badgeR, badgeR);
  grad.addColorStop(0, badgeBg);
  grad.addColorStop(1, badgeBg2);

  drawRoundedRect(ctx, -badgeR, -badgeR, badgeR * 2, badgeR * 2, rad);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.4 * unit);
  ctx.strokeStyle = burst > 0 ? 'rgba(16,185,129,0.75)' : borderCol;
  ctx.stroke();

  const glow = ctx.createRadialGradient(
    hoverX * 10 * unit,
    hoverY * 10 * unit,
    2 * unit,
    0,
    0,
    badgeR,
  );
  if (burst > 0) {
    glow.addColorStop(0, `rgba(16,185,129,${0.28 * burstEase})`);
    glow.addColorStop(0.55, `rgba(247,147,26,${0.18 * burstEase})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    glow.addColorStop(0, `rgba(247,147,26,${0.12 + 0.1 * hoverAmt})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
  }
  drawRoundedRect(ctx, -badgeR, -badgeR, badgeR * 2, badgeR * 2, rad);
  ctx.fillStyle = glow;
  ctx.fill();

  const sep = lerp(18.5, 14.5, scroll) * unit;
  const arch = lerp(19, 13, scroll) * unit;
  const tiltX = hoverX * 2.6 * unit;
  const tiltY = hoverY * 2.2 * unit;

  ctx.save();
  ctx.lineCap = 'round';

  const upperGrad = ctx.createLinearGradient(-sep, 0, sep, 0);
  upperGrad.addColorStop(0, railFiat);
  upperGrad.addColorStop(0.5, burst > 0 ? emerald : btcHi);
  upperGrad.addColorStop(1, railBtc);

  ctx.beginPath();
  ctx.moveTo(-sep + tiltX * 0.4, -4 * unit + tiltY * 0.3);
  ctx.bezierCurveTo(
    -sep * 0.35,
    -arch - 5 * unit,
    sep * 0.35,
    -arch - 5 * unit,
    sep + tiltX * 0.4,
    -4 * unit + tiltY * 0.3,
  );
  ctx.strokeStyle = upperGrad;
  ctx.lineWidth = Math.max(1.2, lerp(2.2, 2.7, scroll) * unit);
  ctx.stroke();

  const lowerGrad = ctx.createLinearGradient(sep, 0, -sep, 0);
  lowerGrad.addColorStop(0, railBtc);
  lowerGrad.addColorStop(0.5, burst > 0 ? emerald : railFiat);
  lowerGrad.addColorStop(1, railFiat);

  ctx.beginPath();
  ctx.moveTo(sep - tiltX * 0.4, 4 * unit - tiltY * 0.3);
  ctx.bezierCurveTo(
    sep * 0.35,
    arch + 5 * unit,
    -sep * 0.35,
    arch + 5 * unit,
    -sep - tiltX * 0.4,
    4 * unit - tiltY * 0.3,
  );
  ctx.strokeStyle = lowerGrad;
  ctx.lineWidth = Math.max(1.2, lerp(2.0, 2.5, scroll) * unit);
  ctx.stroke();

  const sampleCubic = (
    t: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
  ): [number, number] => {
    const mt = 1 - t;
    return [
      mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
      mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
    ];
  };

  for (let i = 0; i < 2; i++) {
    const phase = (time * 0.42 + i * 0.5) % 1;
    const [ux, uy] = sampleCubic(
      phase,
      -sep + tiltX * 0.4,
      -4 * unit + tiltY * 0.3,
      -sep * 0.35,
      -arch - 5 * unit,
      sep * 0.35,
      -arch - 5 * unit,
      sep + tiltX * 0.4,
      -4 * unit + tiltY * 0.3,
    );
    ctx.beginPath();
    ctx.arc(ux, uy, Math.max(1.3, (2.3 + hoverAmt * 0.8) * unit), 0, Math.PI * 2);
    ctx.fillStyle = burst > 0 ? emerald : phase > 0.5 ? btcCol : dollarCol;
    ctx.fill();

    const phase2 = (time * 0.36 + i * 0.5 + 0.25) % 1;
    const [lx, ly] = sampleCubic(
      phase2,
      sep - tiltX * 0.4,
      4 * unit - tiltY * 0.3,
      sep * 0.35,
      arch + 5 * unit,
      -sep * 0.35,
      arch + 5 * unit,
      -sep - tiltX * 0.4,
      4 * unit - tiltY * 0.3,
    );
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(1.1, (1.8 + hoverAmt * 0.6) * unit), 0, Math.PI * 2);
    ctx.fillStyle = burst > 0 ? emerald : btcHi;
    ctx.fill();
  }
  ctx.restore();

  const nexusR = (2.6 + 1.2 * Math.sin(time * 3) * (1 - scroll * 0.5) + burstEase * 3.2) * unit;
  ctx.beginPath();
  ctx.arc(tiltX * 0.2, tiltY * 0.2, Math.max(1, nexusR), 0, Math.PI * 2);
  ctx.fillStyle = burst > 0 ? emerald : btcCol;
  ctx.fill();

  const glyphScale = lerp(0.95, 1.06, scroll) * unit * (1 + burstEase * 0.08);
  const strokeW = lerp(2.5, 2.9, scroll);
  const floatOffset = Math.sin(time * 2.1) * 1.1 * (1 - scroll * 0.7) * unit;

  drawDollarGlyph(
    ctx,
    -sep + tiltX * 0.5,
    floatOffset + tiltY * 0.5,
    glyphScale,
    burst > 0 && burst < 0.6 ? emerald : dollarCol,
    strokeW,
  );
  drawBitcoinGlyph(
    ctx,
    sep + tiltX * 0.5,
    -floatOffset + tiltY * 0.5,
    glyphScale,
    burst > 0 && burst < 0.45 ? btcHi : btcCol,
    strokeW,
  );

  if (burst > 0) {
    const waveR = lerp(8, 42, burstRing) * unit;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(16,185,129,${(1 - burstRing) * 0.9})`;
    ctx.lineWidth = Math.max(1.2, 2.6 * (1 - burstRing) * unit);
    ctx.stroke();

    const waveR2 = lerp(4, 34, burstRing) * unit;
    ctx.beginPath();
    ctx.arc(0, 0, waveR2, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(247,147,26,${(1 - burstRing) * 0.7})`;
    ctx.lineWidth = Math.max(1, 1.8 * (1 - burstRing) * unit);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPolarityMark(p: DrawParams): void {
  const { ctx, size, time, theme, hoverX, hoverY, hoverAmt, scroll, burst } = p;
  const cx = size / 2;
  const cy = size / 2;
  const unit = size / 100;
  const isDark = theme === 'dark';

  const ringOuter = isDark ? '#0f172a' : '#ffffff';
  const ringBorder = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.16)';
  const dollarCol = isDark ? '#e2e8f0' : '#0f172a';
  const btcCol = '#f7931a';
  const emerald = '#10b981';

  const burstEase = burst > 0 ? Math.sin(burst * Math.PI) : 0;
  const burstRing = burst > 0 ? easeOutCubic(burst) : 0;

  const depthFactor = (1 - scroll * 0.85) * (1 - burstEase * 0.9);
  const rotY = (Math.sin(time * 1.4) * 0.22 + hoverX * 0.42) * depthFactor;
  const rotX = (Math.cos(time * 1.1) * 0.14 - hoverY * 0.34) * depthFactor;

  ctx.save();
  ctx.translate(cx, cy);

  const r = 42 * unit;
  const coinGrad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2 * unit, 0, 0, r);
  coinGrad.addColorStop(0, isDark ? '#1e293b' : '#ffffff');
  coinGrad.addColorStop(1, ringOuter);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = coinGrad;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.6 * unit);
  ctx.strokeStyle = burst > 0 ? emerald : ringBorder;
  ctx.stroke();

  ctx.save();
  ctx.rotate(time * 1.15);
  ctx.beginPath();
  ctx.arc(0, 0, 35 * unit, -0.5, 1.25);
  ctx.strokeStyle = burst > 0 ? emerald : 'rgba(247,147,26,0.75)';
  ctx.lineWidth = Math.max(1, 2.1 * unit);
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 35 * unit, Math.PI - 0.5, Math.PI + 1.25);
  ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.32)';
  ctx.lineWidth = Math.max(1, 1.8 * unit);
  ctx.stroke();
  ctx.restore();

  const planeShiftX = rotY * 14 * unit;
  const planeShiftY = rotX * 10 * unit;
  const planeScaleX = Math.max(0.76, Math.cos(rotY));
  const sep = lerp(14, 12.5, scroll) * unit;

  ctx.beginPath();
  ctx.moveTo(-sep - planeShiftX * 0.5, 10 * unit - planeShiftY * 0.4);
  ctx.lineTo(sep + planeShiftX * 0.5, -10 * unit + planeShiftY * 0.4);
  ctx.strokeStyle = burst > 0 ? emerald : 'rgba(247,147,26,0.35)';
  ctx.lineWidth = Math.max(1, (2.2 + hoverAmt * 1.2) * unit);
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.save();
  ctx.translate(-sep - planeShiftX * 0.6, -planeShiftY * 0.5);
  ctx.scale(planeScaleX, 1);
  ctx.beginPath();
  ctx.arc(0, 0, 17 * unit, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(15,23,42,0.86)' : 'rgba(248,250,252,0.92)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.3 * unit);
  ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.22)';
  ctx.stroke();
  drawDollarGlyph(ctx, 0, 0, 0.85 * unit, burst > 0 ? emerald : dollarCol, 2.7);
  ctx.restore();

  ctx.save();
  ctx.translate(sep + planeShiftX * 0.6, planeShiftY * 0.5);
  ctx.scale(planeScaleX, 1);
  ctx.beginPath();
  ctx.arc(0, 0, 17.5 * unit, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.96)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.6 * unit);
  ctx.strokeStyle = burst > 0 ? emerald : btcCol;
  ctx.stroke();
  drawBitcoinGlyph(ctx, 0, 0, 0.88 * unit, btcCol, 2.8);
  ctx.restore();

  if (burst > 0) {
    const waveR = lerp(12, 43, burstRing) * unit;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(16,185,129,${(1 - burstRing) * 0.92})`;
    ctx.lineWidth = Math.max(1.2, 2.6 * (1 - burstRing) * unit);
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + burstRing * 0.4;
      const dist = lerp(18, 41, burstRing) * unit;
      ctx.beginPath();
      ctx.arc(
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        Math.max(1, 2.1 * (1 - burstRing) * unit),
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = i % 2 === 0 ? emerald : btcCol;
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawConduitMark(p: DrawParams): void {
  const { ctx, size, time, theme, hoverX, hoverY, hoverAmt, scroll, burst } = p;
  const cx = size / 2;
  const cy = size / 2;
  const unit = size / 100;
  const isDark = theme === 'dark';

  const bg = isDark ? '#020617' : '#f8fafc';
  const bg2 = isDark ? '#0f172a' : '#ffffff';
  const borderCol = isDark ? 'rgba(148,163,184,0.24)' : 'rgba(15,23,42,0.14)';
  const dollarCol = isDark ? '#e2e8f0' : '#0f172a';
  const btcCol = '#f7931a';
  const emerald = '#10b981';

  const burstEase = burst > 0 ? Math.sin(burst * Math.PI) : 0;
  const burstRing = burst > 0 ? easeOutCubic(burst) : 0;

  ctx.save();
  ctx.translate(cx, cy);

  const half = 42 * unit;
  const rad = lerp(16, 14, scroll) * unit;
  const grad = ctx.createLinearGradient(-half, -half, half, half);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, bg2);
  drawRoundedRect(ctx, -half, -half, half * 2, half * 2, rad);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.5 * unit);
  ctx.strokeStyle = burst > 0 ? emerald : borderCol;
  ctx.stroke();

  if (burst > 0) {
    const glow = ctx.createRadialGradient(0, 0, 2 * unit, 0, 0, half);
    glow.addColorStop(0, `rgba(16,185,129,${0.3 * burstEase})`);
    glow.addColorStop(0.6, `rgba(247,147,26,${0.16 * burstEase})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    drawRoundedRect(ctx, -half, -half, half * 2, half * 2, rad);
    ctx.fillStyle = glow;
    ctx.fill();
  }

  const nodeX = lerp(22, 18.5, scroll) * unit;
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.1)';
  ctx.lineWidth = Math.max(1, 1.2 * unit);
  ctx.beginPath();
  ctx.moveTo(-34 * unit, -14 * unit);
  ctx.lineTo(34 * unit, -14 * unit);
  ctx.moveTo(-34 * unit, 14 * unit);
  ctx.lineTo(34 * unit, 14 * unit);
  ctx.stroke();

  const pullY = hoverY * 5 * unit * (1 - scroll * 0.6);
  const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
  const pts: [number, number][] = [
    [-nodeX + 8 * unit, 0],
    [-4 * unit, -6.5 * unit + pullY * 0.6],
    [1.5 * unit, 1.5 * unit + pullY],
    [4.5 * unit, -1.5 * unit + pullY],
    [nodeX - 8 * unit, 0],
  ];

  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i]![0], pts[i]![1]);
  }
  ctx.strokeStyle =
    burst > 0
      ? `rgba(16,185,129,${0.55 + 0.45 * burstEase})`
      : `rgba(247,147,26,${0.28 + 0.25 * pulse + 0.2 * hoverAmt})`;
  ctx.lineWidth = Math.max(2, (5.2 + burstEase * 3.5) * unit);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i]![0], pts[i]![1]);
  }
  ctx.strokeStyle = burst > 0 ? emerald : '#f6c56b';
  ctx.lineWidth = Math.max(1.2, lerp(2.1, 2.5, scroll) * unit);
  ctx.stroke();

  const t = (time * 0.95) % 1;
  const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
  const segT = t * (pts.length - 1) - seg;
  const px = lerp(pts[seg]![0], pts[seg + 1]![0], segT);
  const py = lerp(pts[seg]![1], pts[seg + 1]![1], segT);
  ctx.beginPath();
  ctx.arc(px, py, Math.max(1.4, (2.6 + hoverAmt * 0.8) * unit), 0, Math.PI * 2);
  ctx.fillStyle = burst > 0 ? '#ffffff' : btcCol;
  ctx.fill();

  const glyphScale = lerp(0.92, 1.0, scroll) * unit * (1 + burstEase * 0.08);
  const strokeW = lerp(2.6, 3.0, scroll);
  drawDollarGlyph(
    ctx,
    -nodeX + hoverX * 1.4 * unit,
    0,
    glyphScale,
    burst > 0 ? emerald : dollarCol,
    strokeW,
  );
  drawBitcoinGlyph(ctx, nodeX + hoverX * 1.4 * unit, 0, glyphScale, btcCol, strokeW);

  if (burst > 0) {
    const halfWave = lerp(18, 44, burstRing) * unit;
    drawRoundedRect(ctx, -halfWave, -halfWave, halfWave * 2, halfWave * 2, rad);
    ctx.strokeStyle = `rgba(16,185,129,${(1 - burstRing) * 0.9})`;
    ctx.lineWidth = Math.max(1.2, 2.6 * (1 - burstRing) * unit);
    ctx.stroke();

    const halfWave2 = lerp(10, 38, burstRing) * unit;
    drawRoundedRect(ctx, -halfWave2, -halfWave2, halfWave2 * 2, halfWave2 * 2, rad * 0.8);
    ctx.strokeStyle = `rgba(247,147,26,${(1 - burstRing) * 0.7})`;
    ctx.lineWidth = Math.max(1, 1.8 * (1 - burstRing) * unit);
    ctx.stroke();
  }

  ctx.restore();
}

const DRAWERS: Record<SatomotoFlowLogoVariant, (p: DrawParams) => void> = {
  'dual-rail': drawDualRailMark,
  polarity: drawPolarityMark,
  conduit: drawConduitMark,
};

interface LiveProps {
  variant: SatomotoFlowLogoVariant;
  theme: SatomotoFlowLogoTheme;
  scroll: number;
  speed: number;
  playing: boolean;
}

export function SatomotoFlowLogo({
  variant = 'conduit',
  size = 40,
  theme = 'dark',
  showWordmark = true,
  scrollProgress = 0,
  burstTrigger = 0,
  onPaymentConfirmed,
  reducedMotion: reducedMotionProp,
  speed = 1,
  playing = true,
  className,
  style,
}: SatomotoFlowLogoProps) {
  const systemReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? systemReduced;
  const clampedScroll = clamp(scrollProgress, 0, 1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverTargetRef = useRef({ x: 0, y: 0, active: false });
  const hoverStateRef = useRef({ x: 0, y: 0, amt: 0 });
  const burstStartRef = useRef<number | null>(null);
  const simTimeRef = useRef(0);
  const liveRef = useRef<LiveProps>({ variant, theme, scroll: clampedScroll, speed, playing });
  // Restarts the rAF loop when it has gone idle (reduced motion) so prop changes still repaint.
  const kickRef = useRef<() => void>(() => undefined);
  const onConfirmedRef = useRef(onPaymentConfirmed);
  const lastTriggerRef = useRef(0);

  useEffect(() => {
    onConfirmedRef.current = onPaymentConfirmed;
  }, [onPaymentConfirmed]);

  useEffect(() => {
    liveRef.current = { variant, theme, scroll: clampedScroll, speed, playing };
    kickRef.current();
  }, [variant, theme, clampedScroll, speed, playing]);

  const fireBurst = useCallback(() => {
    burstStartRef.current = performance.now();
    kickRef.current();
    onConfirmedRef.current?.();
  }, []);

  useEffect(() => {
    if (burstTrigger > 0 && burstTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = burstTrigger;
      fireBurst();
    }
  }, [burstTrigger, fireBurst]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    let rafId = 0;
    let running = false;
    let lastNow = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - lastNow) / 1000);
      lastNow = now;
      const live = liveRef.current;

      const target = hoverTargetRef.current;
      const hs = hoverStateRef.current;
      const damp = reducedMotion ? 1 : 1 - Math.exp(-10 * dt);
      hs.x = lerp(hs.x, target.active ? target.x : 0, damp);
      hs.y = lerp(hs.y, target.active ? target.y : 0, damp);
      hs.amt = lerp(hs.amt, target.active ? 1 : 0, damp);

      if (live.playing && !reducedMotion) {
        simTimeRef.current += dt * live.speed * (1 + hs.amt * 0.85);
      }

      let burst = 0;
      if (burstStartRef.current !== null) {
        const elapsed = (now - burstStartRef.current) / (reducedMotion ? 350 : 950);
        if (elapsed >= 1) {
          burstStartRef.current = null;
        } else {
          burst = clamp(elapsed, 0.0001, 1);
        }
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      DRAWERS[live.variant]({
        ctx,
        size,
        time: reducedMotion ? 0.35 : simTimeRef.current,
        theme: live.theme,
        hoverX: hs.x,
        hoverY: hs.y,
        hoverAmt: hs.amt,
        scroll: live.scroll,
        burst,
      });
      ctx.restore();

      if (!reducedMotion || burstStartRef.current !== null || hs.amt > 0.01) {
        rafId = requestAnimationFrame(draw);
      } else {
        running = false;
      }
    };

    const kick = () => {
      if (running) return;
      running = true;
      lastNow = performance.now();
      rafId = requestAnimationFrame(draw);
    };

    kickRef.current = kick;
    kick();
    return () => {
      cancelAnimationFrame(rafId);
      running = false;
      kickRef.current = () => undefined;
    };
  }, [size, reducedMotion]);

  const handlePointerMove = useCallback((e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    hoverTargetRef.current = { x: clamp(nx, -1, 1), y: clamp(ny, -1, 1), active: true };
    kickRef.current();
  }, []);

  const handlePointerLeave = useCallback(() => {
    hoverTargetRef.current = { x: 0, y: 0, active: false };
    kickRef.current();
  }, []);

  const wordmarkFontSize = Math.max(15, Math.round(size * lerp(0.5, 0.45, clampedScroll)));
  const wordmarkColor = theme === 'dark' ? '#f8fafc' : '#0f172a';

  return (
    <span
      className={className}
      data-variant={variant}
      data-theme={theme}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: Math.round(size * 0.28),
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={fireBurst}
        role="img"
        aria-label="Satomoto Flow"
        style={{
          width: size,
          height: size,
          display: 'block',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      />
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
            color: wordmarkColor,
            whiteSpace: 'nowrap',
            transition: 'color 0.25s ease',
          }}
        >
          Satomoto <span style={{ color: theme === 'dark' ? '#f7931a' : '#d97706' }}>Flow</span>
        </span>
      ) : null}
    </span>
  );
}

export default SatomotoFlowLogo;
