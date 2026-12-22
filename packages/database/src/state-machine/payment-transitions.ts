import {
  InvalidStateTransitionError,
  assertPaymentTransition,
  canTransitionPayment,
  type PaymentStatus,
} from '@satoshiflow/contracts';

export type TransitionOutcome = 'applied' | 'duplicate' | 'rejected';

export type SettlementEvidenceKind =
  | 'quote_locked'
  | 'instructions_issued'
  | 'onchain_mempool'
  | 'onchain_confirmed'
  | 'lightning_merchant_settled'
  | 'lightning_fee_settled'
  | 'fee_obligation_recorded'
  | 'partial_leg'
  | 'underpaid'
  | 'expired'
  | 'failed'
  | 'rbf_replaced'
  | 'accounted'
  | 'simulation_confirm';

export interface SettlementEvidence {
  eventId: string;
  kind: SettlementEvidenceKind;
  /** On-chain confirmations observed (0 = mempool / 0-conf). */
  confirmations?: number;
  rbfPossible?: boolean;
  /** Node-verified proof payload (txid/vout, r_hash, etc.). Required for PAID/ACCOUNTED. */
  nodeProof?: Record<string, unknown>;
  merchantLegSettled?: boolean;
  feeLegSettled?: boolean;
  feeObligationRecorded?: boolean;
}

export interface PaymentTransitionInput {
  paymentId: string;
  from: PaymentStatus;
  to: PaymentStatus;
  evidence: SettlementEvidence;
  /** Lab-only: allow simulation_confirm evidence. Forbidden in production. */
  allowSimulation?: boolean;
}

export interface PaymentTransitionResult {
  outcome: TransitionOutcome;
  from: PaymentStatus;
  to: PaymentStatus;
  reason?: string;
}

export interface AuditLogDraft {
  action: string;
  entityType: string;
  entityId: string;
  fromStatus: string;
  toStatus: string;
  details: Record<string, unknown>;
}

/**
 * Enforce PAYMENT_STATE_MACHINES.md transitions + hard evidence rules.
 * Idempotent on evidence.eventId via the provided seenEventIds set.
 */
export function transitionPayment(
  input: PaymentTransitionInput,
  seenEventIds: Set<string>,
): PaymentTransitionResult & { audit?: AuditLogDraft } {
  if (seenEventIds.has(input.evidence.eventId)) {
    return {
      outcome: 'duplicate',
      from: input.from,
      to: input.to,
      reason: `Duplicate evidence ${input.evidence.eventId}`,
    };
  }

  if (!canTransitionPayment(input.from, input.to)) {
    return {
      outcome: 'rejected',
      from: input.from,
      to: input.to,
      reason: `Illegal payment transition ${input.from} → ${input.to}`,
    };
  }

  const evidenceRejection = validateEvidenceForTransition(input);
  if (evidenceRejection !== undefined) {
    return {
      outcome: 'rejected',
      from: input.from,
      to: input.to,
      reason: evidenceRejection,
    };
  }

  // Structural assert (mirrors contracts helper) after evidence checks.
  assertPaymentTransition(input.from, input.to);

  seenEventIds.add(input.evidence.eventId);

  const audit: AuditLogDraft = {
    action: 'payment.transition',
    entityType: 'PaymentIntent',
    entityId: input.paymentId,
    fromStatus: input.from,
    toStatus: input.to,
    details: {
      eventId: input.evidence.eventId,
      kind: input.evidence.kind,
      confirmations: input.evidence.confirmations ?? null,
      rbfPossible: input.evidence.rbfPossible ?? null,
      nodeProof: input.evidence.nodeProof ?? null,
    },
  };

  return {
    outcome: 'applied',
    from: input.from,
    to: input.to,
    audit,
  };
}

function validateEvidenceForTransition(input: PaymentTransitionInput): string | undefined {
  const { to, evidence, allowSimulation = false } = input;

  if (evidence.kind === 'simulation_confirm' && !allowSimulation) {
    return 'Simulation confirm is forbidden outside lab environments';
  }

  // 0-conf / mempool must never jump to PAID (full-RBF awareness).
  if (to === 'PAID') {
    if (evidence.kind === 'onchain_mempool') {
      return '0-conf mempool detection cannot transition to PAID';
    }
    if (evidence.confirmations === 0) {
      return 'Zero confirmations cannot transition to PAID';
    }
    if (evidence.rbfPossible === true && (evidence.confirmations ?? 0) < 1) {
      return 'RBF-possible 0-conf cannot transition to PAID';
    }
    if (evidence.kind === 'simulation_confirm' && !allowSimulation) {
      return 'Simulation cannot mark PAID outside lab';
    }

    const hasNodeProof =
      evidence.nodeProof !== undefined && Object.keys(evidence.nodeProof).length > 0;
    const feeOk =
      evidence.feeLegSettled === true || evidence.feeObligationRecorded === true;
    const merchantOk = evidence.merchantLegSettled === true;

    if (!hasNodeProof) {
      return 'PAID requires node-verified proof';
    }
    if (!merchantOk) {
      return 'PAID requires verified merchant leg settlement';
    }
    if (!feeOk) {
      return 'PAID requires fee leg settlement or FeeObligation';
    }
  }

  if (to === 'ACCOUNTED') {
    if (input.from !== 'PAID') {
      return 'ACCOUNTED requires prior PAID status';
    }
    if (evidence.kind !== 'accounted') {
      return 'ACCOUNTED requires accounted evidence';
    }
  }

  if (to === 'PAYMENT_DETECTED' && evidence.kind === 'onchain_confirmed') {
    // Confirmed inclusion should move to CONFIRMING, not linger as detected-only.
    // Allow if caller intentionally maps first sighting; no hard reject.
  }

  if (to === 'PAYMENT_DETECTED' && (evidence.confirmations ?? 0) > 0) {
    // Detected with confirmations is odd but not illegal; watcher may race.
  }

  return undefined;
}

export function assertTransitionOrThrow(input: PaymentTransitionInput, seen: Set<string>): void {
  const result = transitionPayment(input, seen);
  if (result.outcome === 'rejected') {
    throw new InvalidStateTransitionError(result.reason ?? 'rejected transition', {
      from: input.from,
      to: input.to,
    });
  }
}
