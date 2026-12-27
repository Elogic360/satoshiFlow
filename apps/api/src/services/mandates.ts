import {
  InMemoryNwcSecretVault,
  nwcPublicHint,
  parseNwcUri,
  redactNwcSecrets,
} from '@satoshiflow/blockchain';
import { SatoshiFlowError, type MandateStatus } from '@satoshiflow/contracts';
import { createPrefixedId } from '@satoshiflow/shared';
import type { CreateMandateRequest } from '@satoshiflow/validation';
import type { AppStore, PaymentMandateRecord } from '../store/types.js';
import type { OutboxWriter } from './outbox-writer.js';

export interface MandateResponse {
  id: string;
  customer_ref: string;
  nwc_pubkey_hint: string | null;
  max_amount_msat: string;
  period: string;
  spent_msat_in_period: string;
  status: MandateStatus;
  expires_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  /** Never includes nwcUri / secret. */
}

export interface MandateServiceOptions {
  vault?: InMemoryNwcSecretVault;
}

export class MandateService {
  private readonly vault: InMemoryNwcSecretVault;

  constructor(
    private readonly store: AppStore,
    private readonly outbox: OutboxWriter,
    options: MandateServiceOptions = {},
  ) {
    this.vault = options.vault ?? new InMemoryNwcSecretVault();
  }

  getVault(): InMemoryNwcSecretVault {
    return this.vault;
  }

  async create(
    merchantId: string,
    input: CreateMandateRequest,
  ): Promise<MandateResponse> {
    let parsed;
    try {
      parsed = parseNwcUri(input.nwcUri);
    } catch (err) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: err instanceof Error ? redactNwcSecrets(err.message) : 'Invalid NWC URI',
      });
    }

    const secretRef = this.vault.store(input.nwcUri);
    const hint = nwcPublicHint(parsed);

    const mandate = await this.store.createMandate({
      id: createPrefixedId('mdt'),
      merchantId,
      customerRef: input.customerRef,
      nwcSecretRef: secretRef,
      nwcPubkeyHint: hint.pubkey,
      maxAmountMsat: BigInt(input.maxAmountMsat),
      period: input.period ?? 'MONTHLY',
      spentMsatInPeriod: 0n,
      periodStartedAt: new Date(),
      status: 'ACTIVE',
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      metadata: input.metadata ?? null,
    });

    const response = toMandateResponse(mandate);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'mandate',
      aggregateId: mandate.id,
      eventType: 'mandate.created',
      evidenceId: `mandate.created:${mandate.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'mandate.created',
        created_at: new Date().toISOString(),
        data: response,
      },
    });

    assertNoSecretLeak(response);
    return response;
  }

  async get(merchantId: string, id: string): Promise<MandateResponse> {
    const mandate = await this.requireMandate(merchantId, id);
    const response = toMandateResponse(mandate);
    assertNoSecretLeak(response);
    return response;
  }

  async list(merchantId: string): Promise<MandateResponse[]> {
    const mandates = await this.store.listMandates(merchantId);
    return mandates.map((mandate) => {
      const response = toMandateResponse(mandate);
      assertNoSecretLeak(response);
      return response;
    });
  }

  async revoke(merchantId: string, id: string): Promise<MandateResponse> {
    return this.setStatus(merchantId, id, 'REVOKED', 'mandate.revoked');
  }

  async pause(merchantId: string, id: string): Promise<MandateResponse> {
    return this.setStatus(merchantId, id, 'PAUSED');
  }

  async resume(merchantId: string, id: string): Promise<MandateResponse> {
    const mandate = await this.requireMandate(merchantId, id);
    if (mandate.status === 'REVOKED' || mandate.status === 'EXPIRED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: `Cannot resume mandate in status ${mandate.status}`,
      });
    }
    const updated = await this.store.updateMandate(merchantId, id, { status: 'ACTIVE' });
    if (!updated) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Mandate not found' });
    }
    return toMandateResponse(updated);
  }

  async emitBudgetExceeded(merchantId: string, mandateId: string): Promise<void> {
    const mandate = await this.requireMandate(merchantId, mandateId);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'mandate',
      aggregateId: mandate.id,
      eventType: 'mandate.budget_exceeded',
      evidenceId: `mandate.budget_exceeded:${mandate.id}:${mandate.spentMsatInPeriod}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'mandate.budget_exceeded',
        created_at: new Date().toISOString(),
        data: toMandateResponse(mandate),
      },
    });
  }

  private async setStatus(
    merchantId: string,
    id: string,
    status: MandateStatus,
    webhookEvent?: 'mandate.revoked',
  ): Promise<MandateResponse> {
    await this.requireMandate(merchantId, id);
    const updated = await this.store.updateMandate(merchantId, id, { status });
    if (!updated) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Mandate not found' });
    }
    const response = toMandateResponse(updated);
    if (webhookEvent) {
      await this.outbox.enqueueAggregateWebhookEvent({
        merchantId,
        aggregateType: 'mandate',
        aggregateId: updated.id,
        eventType: webhookEvent,
        evidenceId: `${webhookEvent}:${updated.id}`,
        payload: {
          id: createPrefixedId('evt'),
          type: webhookEvent,
          created_at: new Date().toISOString(),
          data: response,
        },
      });
    }
    return response;
  }

  private async requireMandate(
    merchantId: string,
    id: string,
  ): Promise<PaymentMandateRecord> {
    const mandate = await this.store.getMandate(merchantId, id);
    if (!mandate) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Mandate not found' });
    }
    return mandate;
  }
}

export function toMandateResponse(mandate: PaymentMandateRecord): MandateResponse {
  return {
    id: mandate.id,
    customer_ref: mandate.customerRef,
    nwc_pubkey_hint: mandate.nwcPubkeyHint,
    max_amount_msat: mandate.maxAmountMsat.toString(),
    period: mandate.period,
    spent_msat_in_period: mandate.spentMsatInPeriod.toString(),
    status: mandate.status,
    expires_at: mandate.expiresAt?.toISOString() ?? null,
    metadata: mandate.metadata,
    created_at: mandate.createdAt.toISOString(),
    updated_at: mandate.updatedAt.toISOString(),
  };
}

function assertNoSecretLeak(response: MandateResponse): void {
  const json = JSON.stringify(response);
  if (/nostr\+walletconnect/i.test(json) || /secret=/i.test(json)) {
    throw new SatoshiFlowError({
      code: 'INTERNAL',
      message: 'Refusing to return mandate payload that may contain NWC secrets',
    });
  }
}
