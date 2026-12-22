import { InvalidStateTransitionError } from '@satoshiflow/contracts';

export const FEE_OBLIGATION_STATUSES = [
  'OPEN',
  'INVOICED',
  'PAID',
  'CANCELLED',
  'WRITTEN_OFF',
] as const;

export type FeeObligationStatus = (typeof FEE_OBLIGATION_STATUSES)[number];

export const ALLOWED_FEE_OBLIGATION_TRANSITIONS: Readonly<
  Record<FeeObligationStatus, readonly FeeObligationStatus[]>
> = {
  OPEN: ['INVOICED', 'PAID', 'CANCELLED', 'WRITTEN_OFF'],
  INVOICED: ['PAID', 'CANCELLED', 'WRITTEN_OFF'],
  PAID: [],
  CANCELLED: [],
  WRITTEN_OFF: [],
};

export function canTransitionFeeObligation(
  from: FeeObligationStatus,
  to: FeeObligationStatus,
): boolean {
  return ALLOWED_FEE_OBLIGATION_TRANSITIONS[from].includes(to);
}

export function assertFeeObligationTransition(
  from: FeeObligationStatus,
  to: FeeObligationStatus,
): void {
  if (!canTransitionFeeObligation(from, to)) {
    throw new InvalidStateTransitionError(
      `Illegal fee obligation transition ${from} → ${to}`,
      { from, to },
    );
  }
}

export interface FeeObligationTransitionInput {
  obligationId: string;
  from: FeeObligationStatus;
  to: FeeObligationStatus;
  eventId: string;
}

export function transitionFeeObligation(
  input: FeeObligationTransitionInput,
  seenEventIds: Set<string>,
): { outcome: 'applied' | 'duplicate' | 'rejected'; reason?: string } {
  if (seenEventIds.has(input.eventId)) {
    return { outcome: 'duplicate', reason: `Duplicate evidence ${input.eventId}` };
  }
  if (!canTransitionFeeObligation(input.from, input.to)) {
    return {
      outcome: 'rejected',
      reason: `Illegal fee obligation transition ${input.from} → ${input.to}`,
    };
  }
  seenEventIds.add(input.eventId);
  return { outcome: 'applied' };
}
