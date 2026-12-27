import { satsToMsats } from '@satoshiflow/money';
import type { ReconciliationByApiKeyResponse } from '@satoshiflow/validation';
import type {
  ApiKeyRecord,
  AppStore,
  FeeObligationRecord,
  PaymentIntentRecord,
} from '../store/types.js';

const SETTLED_PAYMENT_STATUSES = new Set(['PAID', 'ACCOUNTED']);
const UNATTRIBUTED_LABEL = 'Dashboard / Unattributed';

interface BucketTotals {
  apiKeyId: string | null;
  keyPrefix: string | null;
  label: string | null;
  businessName: string | null;
  paymentCount: number;
  settledMerchantMsat: bigint;
  feeObligationMsat: bigint;
  settledFeeMsat: bigint;
  expectedFeeMsat: bigint;
}

function emptyBucket(
  apiKeyId: string | null,
  key: ApiKeyRecord | undefined,
): BucketTotals {
  if (apiKeyId === null) {
    return {
      apiKeyId: null,
      keyPrefix: null,
      label: UNATTRIBUTED_LABEL,
      businessName: UNATTRIBUTED_LABEL,
      paymentCount: 0,
      settledMerchantMsat: 0n,
      feeObligationMsat: 0n,
      settledFeeMsat: 0n,
      expectedFeeMsat: 0n,
    };
  }
  return {
    apiKeyId,
    keyPrefix: key?.prefix ?? null,
    label: key?.label ?? null,
    businessName: key?.businessName ?? null,
    paymentCount: 0,
    settledMerchantMsat: 0n,
    feeObligationMsat: 0n,
    settledFeeMsat: 0n,
    expectedFeeMsat: 0n,
  };
}

function obligationMsat(obligation: FeeObligationRecord): bigint {
  return obligation.feeMsats ?? satsToMsats(obligation.amountSats);
}

function paymentFeeMsat(payment: PaymentIntentRecord): bigint {
  return payment.feeMsats ?? satsToMsats(payment.feeAmountSats);
}

function serializeBucket(bucket: BucketTotals) {
  const discrepancy = bucket.expectedFeeMsat - bucket.settledFeeMsat;
  const discrepancyMsat = discrepancy < 0n ? -discrepancy : discrepancy;
  return {
    apiKeyId: bucket.apiKeyId,
    keyPrefix: bucket.keyPrefix,
    label: bucket.label,
    businessName: bucket.businessName,
    paymentCount: bucket.paymentCount,
    settledMerchantMsat: bucket.settledMerchantMsat.toString(),
    feeObligationMsat: bucket.feeObligationMsat.toString(),
    settledFeeMsat: bucket.settledFeeMsat.toString(),
    discrepancyMsat: discrepancyMsat.toString(),
    status: discrepancyMsat === 0n ? ('CLEAN' as const) : ('DISCREPANCIES_FOUND' as const),
  };
}

export class ReconciliationByApiKeyService {
  constructor(private readonly store: AppStore) {}

  async summarize(
    merchantId: string,
    apiKeyId?: string,
  ): Promise<ReconciliationByApiKeyResponse> {
    const [keys, payments, obligations] = await Promise.all([
      this.store.listApiKeys(merchantId),
      this.store.listSettledPaymentsForReconciliation(merchantId),
      this.store.listFeeObligations(merchantId),
    ]);
    const scopedKeys = apiKeyId ? keys.filter((key) => key.id === apiKeyId) : keys;
    const scopedPayments = apiKeyId
      ? payments.filter((payment) => payment.apiKeyId === apiKeyId)
      : payments;
    const scopedObligations = apiKeyId
      ? obligations.filter((obligation) => obligation.apiKeyId === apiKeyId)
      : obligations;

    const keysById = new Map(scopedKeys.map((key) => [key.id, key]));
    const buckets = new Map<string, BucketTotals>();

    const bucketFor = (apiKeyId: string | null): BucketTotals => {
      const mapKey = apiKeyId ?? '__unattributed__';
      const existing = buckets.get(mapKey);
      if (existing) {
        return existing;
      }
      const created = emptyBucket(apiKeyId, apiKeyId ? keysById.get(apiKeyId) : undefined);
      buckets.set(mapKey, created);
      return created;
    };

    for (const key of scopedKeys) {
      bucketFor(key.id);
    }

    const paidObligationPaymentIds = new Set(
      scopedObligations
        .filter((obligation) => obligation.status === 'PAID' && obligation.paymentIntentId)
        .map((obligation) => obligation.paymentIntentId as string),
    );

    for (const payment of scopedPayments) {
      if (!SETTLED_PAYMENT_STATUSES.has(payment.status)) {
        continue;
      }
      const bucket = bucketFor(payment.apiKeyId);
      if (!bucket.label && payment.apiKeyLabel) {
        bucket.label = payment.apiKeyLabel;
      }
      if (!bucket.businessName && payment.apiKeyBusinessName) {
        bucket.businessName = payment.apiKeyBusinessName;
      }
      bucket.paymentCount += 1;
      bucket.settledMerchantMsat += satsToMsats(payment.merchantAmountSats);
      bucket.expectedFeeMsat += paymentFeeMsat(payment);
      if (payment.feePaymentStatus === 'SETTLED' && !paidObligationPaymentIds.has(payment.id)) {
        bucket.settledFeeMsat += paymentFeeMsat(payment);
      }
    }

    for (const obligation of scopedObligations) {
      const bucket = bucketFor(obligation.apiKeyId);
      if (!bucket.label && obligation.apiKeyLabel) {
        bucket.label = obligation.apiKeyLabel;
      }
      if (!bucket.businessName && obligation.apiKeyBusinessName) {
        bucket.businessName = obligation.apiKeyBusinessName;
      }
      const amount = obligationMsat(obligation);
      bucket.feeObligationMsat += amount;
      if (obligation.status === 'PAID') {
        bucket.settledFeeMsat += amount;
      }
    }

    const businesses = [...buckets.values()]
      .filter((bucket) => bucket.apiKeyId !== null || bucket.paymentCount > 0 || bucket.feeObligationMsat > 0n)
      .sort((a, b) => {
        if (a.apiKeyId === null) return 1;
        if (b.apiKeyId === null) return -1;
        return (a.businessName ?? a.label ?? a.apiKeyId).localeCompare(
          b.businessName ?? b.label ?? b.apiKeyId,
        );
      })
      .map(serializeBucket);

    const all: BucketTotals = {
      apiKeyId: null,
      keyPrefix: null,
      label: 'All Businesses',
      businessName: 'All Businesses',
      paymentCount: 0,
      settledMerchantMsat: 0n,
      feeObligationMsat: 0n,
      settledFeeMsat: 0n,
      expectedFeeMsat: 0n,
    };
    for (const bucket of buckets.values()) {
      all.paymentCount += bucket.paymentCount;
      all.settledMerchantMsat += bucket.settledMerchantMsat;
      all.feeObligationMsat += bucket.feeObligationMsat;
      all.settledFeeMsat += bucket.settledFeeMsat;
      all.expectedFeeMsat += bucket.expectedFeeMsat;
    }

    return {
      businesses,
      allBusinesses: serializeBucket(all),
    };
  }
}
