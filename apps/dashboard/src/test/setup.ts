import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom does not implement Canvas 2D; stub enough for RoutingTopology3D and SatomotoFlowLogo mounts.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => {
    const noop = () => undefined;
    return {
      setTransform: noop,
      clearRect: noop,
      fillRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      translate: noop,
      scale: noop,
      rotate: noop,
      closePath: noop,
      stroke: noop,
      fill: noop,
      arc: noop,
      ellipse: noop,
      fillText: noop,
      save: noop,
      restore: noop,
      setLineDash: noop,
      measureText: (text: string) => ({ width: String(text).length * 7 }),
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
      canvas: document.createElement('canvas'),
      globalAlpha: 1,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      font: '',
      textAlign: 'start',
      textBaseline: 'alphabetic',
      shadowColor: '',
      shadowBlur: 0,
    };
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}