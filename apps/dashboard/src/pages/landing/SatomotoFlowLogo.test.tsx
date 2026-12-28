/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BITCOIN_PATH,
  CONDUIT_PATH,
  DOLLAR_PATH,
  SatomotoFlowLogo,
} from './SatomotoFlowLogo.js';

describe('SatomotoFlowLogo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders mark-only by default with the exact conduit geometry and aria-label', () => {
    const { container } = render(<SatomotoFlowLogo />);
    expect(screen.getByRole('img', { name: 'Satomoto Flow' })).toBeInTheDocument();
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute('data-variant', 'conduit');
    expect(wrapper).toHaveAttribute('data-theme', 'dark');
    expect(wrapper).toHaveAttribute('data-mark-only', 'true');
    expect(container.querySelector('.satomoto-wordmark')).toBeNull();
    expect(wrapper.textContent ?? '').not.toMatch(/Satomoto\s*Flow/);
    expect(container.innerHTML).toContain(DOLLAR_PATH);
    expect(container.innerHTML).toContain(BITCOIN_PATH);
    expect(container.innerHTML).toContain(CONDUIT_PATH);
  });

  it('optionally shows the wordmark when showWordmark is true', () => {
    const { container } = render(<SatomotoFlowLogo showWordmark />);
    expect(container.querySelector('.satomoto-wordmark')).toHaveTextContent('Satomoto Flow');
    expect(container.firstElementChild).toHaveAttribute('data-mark-only', 'false');
  });

  it('sizes the SVG mark when requested', () => {
    render(<SatomotoFlowLogo size={64} theme="light" />);
    const mark = screen.getByRole('img', { name: 'Satomoto Flow' });
    expect(mark).toHaveStyle({ width: '64px', height: '64px' });
    expect(mark.tagName.toLowerCase()).toBe('svg');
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

  it('supports reduced-motion without crashing pointer interactions', () => {
    const onPaymentConfirmed = vi.fn();
    render(<SatomotoFlowLogo reducedMotion onPaymentConfirmed={onPaymentConfirmed} />);
    const mark = screen.getByRole('img', { name: 'Satomoto Flow' });
    fireEvent.pointerMove(mark.parentElement as HTMLElement, { clientX: 10, clientY: 10 });
    fireEvent.pointerLeave(mark.parentElement as HTMLElement);
    fireEvent.click(mark);
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(1);
  });
});
