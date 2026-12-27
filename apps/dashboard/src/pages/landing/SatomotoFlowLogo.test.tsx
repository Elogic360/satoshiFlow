/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SatomotoFlowLogo } from './SatomotoFlowLogo.js';

describe('SatomotoFlowLogo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the conduit mark with the Satomoto Flow wordmark by default', () => {
    const { container } = render(<SatomotoFlowLogo />);
    expect(screen.getByRole('img', { name: 'Satomoto Flow' })).toBeInTheDocument();
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute('data-variant', 'conduit');
    expect(wrapper).toHaveAttribute('data-theme', 'dark');
    expect(wrapper).toHaveTextContent('Satomoto Flow');
  });

  it('hides the wordmark and sizes the canvas when requested', () => {
    const { container } = render(<SatomotoFlowLogo size={64} showWordmark={false} theme="light" />);
    expect(container.querySelector('.satomoto-wordmark')).toBeNull();
    const canvas = screen.getByRole('img', { name: 'Satomoto Flow' });
    expect(canvas).toHaveStyle({ width: '64px', height: '64px' });
  });

  it.each(['conduit', 'dual-rail', 'polarity'] as const)(
    'draws the %s variant without throwing',
    async (variant) => {
      render(<SatomotoFlowLogo variant={variant} scrollProgress={0.5} />);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40));
      });
      expect(screen.getByRole('img', { name: 'Satomoto Flow' })).toBeInTheDocument();
    },
  );

  it('fires onPaymentConfirmed on click and on burstTrigger changes only', () => {
    const onPaymentConfirmed = vi.fn();
    const { rerender } = render(
      <SatomotoFlowLogo burstTrigger={0} onPaymentConfirmed={onPaymentConfirmed} />,
    );
    expect(onPaymentConfirmed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('img', { name: 'Satomoto Flow' }));
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(1);

    rerender(<SatomotoFlowLogo burstTrigger={1} onPaymentConfirmed={onPaymentConfirmed} />);
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(2);

    rerender(<SatomotoFlowLogo burstTrigger={1} onPaymentConfirmed={() => onPaymentConfirmed()} />);
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(2);
  });

  it('degrades gracefully when the canvas 2D context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const onPaymentConfirmed = vi.fn();
    render(<SatomotoFlowLogo reducedMotion onPaymentConfirmed={onPaymentConfirmed} />);
    const canvas = screen.getByRole('img', { name: 'Satomoto Flow' });
    fireEvent.pointerMove(canvas, { clientX: 10, clientY: 10 });
    fireEvent.pointerLeave(canvas);
    fireEvent.click(canvas);
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(1);
  });
});
