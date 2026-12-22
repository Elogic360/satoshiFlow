import { describe, expect, it } from 'vitest';
import { PAYMENT_STATUSES, type PaymentStatus } from '@satoshiflow/contracts';
import {
  ALLOWED_FEE_OBLIGATION_TRANSITIONS,
  canTransitionFeeObligation,
  transitionFeeObligation,
  transitionPayment,
  type SettlementEvidence,
} from '../index.js';
import { ALLOWED_PAYMENT_TRANSITIONS, canTransitionPayment } from '@satoshiflow/contracts';

function paidEvidence(eventId: string): SettlementEvidence {
  return {
    eventId,
    kind: 'onchain_confirmed',
    confirmations: 1,
    rbfPossible: false,
    merchantLegSettled: true,
    feeLegSettled: true,
    nodeProof: { txid: 'cd'.repeat(32), merchantVout: 0, feeVout: 1 },
  };
}

describe('@satoshiflow/database payment state machine', () => {
  it('covers the full allowed transition matrix from contracts', () => {
    for (const from of PAYMENT_STATUSES) {
      for (const to of PAYMENT_STATUSES) {
        const allowed = ALLOWED_PAYMENT_TRANSITIONS[from].includes(to);
        expect(canTransitionPayment(from, to)).toBe(allowed);
      }
    }
  });

  it('applies CREATED → QUOTED → PAYMENT_READY and records audit', () => {
    const seen = new Set<string>();
    const quoted = transitionPayment(
      {
        paymentId: 'pay_1',
        from: 'CREATED',
        to: 'QUOTED',
        evidence: { eventId: 'quote:1', kind: 'quote_locked' },
      },
      seen,
    );
    expect(quoted.outcome).toBe('applied');
    expect(quoted.audit?.toStatus).toBe('QUOTED');

    const ready = transitionPayment(
      {
        paymentId: 'pay_1',
        from: 'QUOTED',
        to: 'PAYMENT_READY',
        evidence: { eventId: 'instr:1', kind: 'instructions_issued' },
      },
      seen,
    );
    expect(ready.outcome).toBe('applied');
  });

  it('is idempotent on the same evidence eventId', () => {
    const seen = new Set<string>();
    const first = transitionPayment(
      {
        paymentId: 'pay_2',
        from: 'CREATED',
        to: 'QUOTED',
        evidence: { eventId: 'quote:dup', kind: 'quote_locked' },
      },
      seen,
    );
    const second = transitionPayment(
      {
        paymentId: 'pay_2',
        from: 'CREATED',
        to: 'QUOTED',
        evidence: { eventId: 'quote:dup', kind: 'quote_locked' },
      },
      seen,
    );
    expect(first.outcome).toBe('applied');
    expect(second.outcome).toBe('duplicate');
  });

  it('rejects forbidden transitions (CREATED → PAID, PAID → PAYMENT_READY)', () => {
    const seen = new Set<string>();
    expect(
      transitionPayment(
        {
          paymentId: 'pay_3',
          from: 'CREATED',
          to: 'PAID',
          evidence: paidEvidence('e1'),
        },
        seen,
      ).outcome,
    ).toBe('rejected');

    expect(
      transitionPayment(
        {
          paymentId: 'pay_3',
          from: 'PAID',
          to: 'PAYMENT_READY',
          evidence: { eventId: 'e2', kind: 'instructions_issued' },
        },
        seen,
      ).outcome,
    ).toBe('rejected');
  });

  it('rejects 0-conf / mempool jumping to PAID', () => {
    const seen = new Set<string>();
    const mempool = transitionPayment(
      {
        paymentId: 'pay_4',
        from: 'PAYMENT_DETECTED',
        to: 'PAID',
        evidence: {
          eventId: 'mempool:1',
          kind: 'onchain_mempool',
          confirmations: 0,
          rbfPossible: true,
          merchantLegSettled: true,
          feeLegSettled: true,
          nodeProof: { txid: 'ef'.repeat(32) },
        },
      },
      seen,
    );
    expect(mempool.outcome).toBe('rejected');
    expect(mempool.reason).toMatch(/0-conf|mempool/i);

    const zeroConf = transitionPayment(
      {
        paymentId: 'pay_4',
        from: 'CONFIRMING',
        to: 'PAID',
        evidence: {
          eventId: 'zero:1',
          kind: 'onchain_confirmed',
          confirmations: 0,
          merchantLegSettled: true,
          feeObligationRecorded: true,
          nodeProof: { txid: 'aa'.repeat(32) },
        },
      },
      seen,
    );
    expect(zeroConf.outcome).toBe('rejected');
  });

  it('rejects PAID without node-verified proof or fee leg', () => {
    const seen = new Set<string>();
    const noProof = transitionPayment(
      {
        paymentId: 'pay_5',
        from: 'CONFIRMING',
        to: 'PAID',
        evidence: {
          eventId: 'noproof',
          kind: 'onchain_confirmed',
          confirmations: 1,
          merchantLegSettled: true,
          feeLegSettled: true,
        },
      },
      seen,
    );
    expect(noProof.outcome).toBe('rejected');
    expect(noProof.reason).toMatch(/node-verified proof/i);

    const noFee = transitionPayment(
      {
        paymentId: 'pay_5',
        from: 'CONFIRMING',
        to: 'PAID',
        evidence: {
          eventId: 'nofee',
          kind: 'onchain_confirmed',
          confirmations: 1,
          merchantLegSettled: true,
          nodeProof: { txid: 'bb'.repeat(32) },
        },
      },
      seen,
    );
    expect(noFee.outcome).toBe('rejected');
    expect(noFee.reason).toMatch(/fee/i);
  });

  it('allows PAID with fee obligation and then ACCOUNTED', () => {
    const seen = new Set<string>();
    const paid = transitionPayment(
      {
        paymentId: 'pay_6',
        from: 'CONFIRMING',
        to: 'PAID',
        evidence: {
          eventId: 'paid:obl',
          kind: 'onchain_confirmed',
          confirmations: 1,
          merchantLegSettled: true,
          feeObligationRecorded: true,
          nodeProof: { txid: '11'.repeat(32), vout: 0 },
        },
      },
      seen,
    );
    expect(paid.outcome).toBe('applied');

    const accounted = transitionPayment(
      {
        paymentId: 'pay_6',
        from: 'PAID',
        to: 'ACCOUNTED',
        evidence: { eventId: 'acct:1', kind: 'accounted', nodeProof: { journal: 'SETTLEMENT_DUAL' } },
      },
      seen,
    );
    expect(accounted.outcome).toBe('applied');
  });

  it('rejects ACCOUNTED from non-PAID and simulation outside lab', () => {
    const seen = new Set<string>();
    expect(
      transitionPayment(
        {
          paymentId: 'pay_7',
          from: 'CONFIRMING',
          to: 'ACCOUNTED',
          evidence: { eventId: 'badacct', kind: 'accounted' },
        },
        seen,
      ).outcome,
    ).toBe('rejected');

    expect(
      transitionPayment(
        {
          paymentId: 'pay_7',
          from: 'PAYMENT_READY',
          to: 'PAID',
          evidence: {
            ...paidEvidence('sim1'),
            kind: 'simulation_confirm',
          },
          allowSimulation: false,
        },
        seen,
      ).outcome,
    ).toBe('rejected');
  });

  it('allows Lightning PAYMENT_READY → PAID with both legs settled', () => {
    const seen = new Set<string>();
    const result = transitionPayment(
      {
        paymentId: 'pay_ln',
        from: 'PAYMENT_READY',
        to: 'PAID',
        evidence: {
          eventId: 'ln:both',
          kind: 'lightning_fee_settled',
          merchantLegSettled: true,
          feeLegSettled: true,
          nodeProof: {
            merchantPaymentHash: 'aa'.repeat(32),
            feePaymentHash: 'bb'.repeat(32),
          },
        },
      },
      seen,
    );
    expect(result.outcome).toBe('applied');
  });

  it('enumerates every status pair rejection path for invalid edges', () => {
    const seen = new Set<string>();
    const illegal: Array<[PaymentStatus, PaymentStatus]> = [];
    for (const from of PAYMENT_STATUSES) {
      for (const to of PAYMENT_STATUSES) {
        if (from === to) continue;
        if (!canTransitionPayment(from, to)) {
          illegal.push([from, to]);
        }
      }
    }
    expect(illegal.length).toBeGreaterThan(20);

    for (const [from, to] of illegal.slice(0, 40)) {
      const outcome = transitionPayment(
        {
          paymentId: `pay_${from}_${to}`,
          from,
          to,
          evidence: {
            eventId: `illegal:${from}:${to}`,
            kind: 'failed',
            ...(to === 'PAID'
              ? {
                  confirmations: 1,
                  merchantLegSettled: true,
                  feeLegSettled: true,
                  nodeProof: { x: 1 },
                }
              : {}),
          },
        },
        seen,
      );
      expect(outcome.outcome).toBe('rejected');
    }
  });
});

describe('@satoshiflow/database fee obligation state machine', () => {
  it('allows OPEN → INVOICED → PAID and rejects PAID → OPEN', () => {
    expect(canTransitionFeeObligation('OPEN', 'INVOICED')).toBe(true);
    expect(canTransitionFeeObligation('INVOICED', 'PAID')).toBe(true);
    expect(canTransitionFeeObligation('PAID', 'OPEN')).toBe(false);
    expect(ALLOWED_FEE_OBLIGATION_TRANSITIONS.PAID).toEqual([]);
  });

  it('is idempotent and rejects illegal fee transitions', () => {
    const seen = new Set<string>();
    expect(
      transitionFeeObligation(
        { obligationId: 'fo1', from: 'OPEN', to: 'INVOICED', eventId: 'fo:1' },
        seen,
      ).outcome,
    ).toBe('applied');
    expect(
      transitionFeeObligation(
        { obligationId: 'fo1', from: 'OPEN', to: 'INVOICED', eventId: 'fo:1' },
        seen,
      ).outcome,
    ).toBe('duplicate');
    expect(
      transitionFeeObligation(
        { obligationId: 'fo1', from: 'PAID', to: 'CANCELLED', eventId: 'fo:2' },
        seen,
      ).outcome,
    ).toBe('rejected');
  });
});
