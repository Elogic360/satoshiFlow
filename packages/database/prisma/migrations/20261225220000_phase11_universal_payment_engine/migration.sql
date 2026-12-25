-- Phase 11: Universal Non-Custodial Payment Engine (additive only)
-- Does not alter PaymentRail or existing payment tables.

CREATE TYPE "SettlementNetwork" AS ENUM (
  'BITCOIN_ONCHAIN',
  'BITCOIN_LIGHTNING',
  'USDT_EVM',
  'USDC_EVM',
  'USDT_TRON',
  'USDC_SOLANA',
  'USDT_TAPROOT_ASSETS'
);

CREATE TYPE "BillingPlanKind" AS ENUM ('ONE_TIME', 'RECURRING', 'METERED', 'LAYAWAY');
CREATE TYPE "BillingInterval" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');
CREATE TYPE "MandateStatus" AS ENUM ('ACTIVE', 'PAUSED', 'REVOKED', 'EXPIRED');
CREATE TYPE "MandatePeriod" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');
CREATE TYPE "SubscriptionStatus" AS ENUM (
  'ACTIVE', 'TRIALING', 'PAST_DUE', 'PAUSED', 'CANCELLED', 'EXPIRED'
);
CREATE TYPE "InstallmentPlanStatus" AS ENUM (
  'OPEN', 'PARTIALLY_PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED'
);
CREATE TYPE "FxPolicy" AS ENUM (
  'FIXED_CRYPTO_TARGET', 'FIAT_PEGGED_DYNAMIC', 'STABLECOIN_1_TO_1'
);

CREATE TABLE "BillingPlan" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "BillingPlanKind" NOT NULL,
    "interval" "BillingInterval",
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "defaultFxPolicy" "FxPolicy" NOT NULL DEFAULT 'FIAT_PEGGED_DYNAMIC',
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 7,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingPlan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BillingPlan_merchantId_active_idx" ON "BillingPlan"("merchantId", "active");

ALTER TABLE "BillingPlan"
  ADD CONSTRAINT "BillingPlan_amountMinor_nonnegative"
  CHECK ("amountMinor" >= 0);

ALTER TABLE "BillingPlan"
  ADD CONSTRAINT "BillingPlan_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PaymentMandate" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "nwcSecretRef" TEXT NOT NULL,
    "nwcPubkeyHint" TEXT,
    "maxAmountMsat" BIGINT NOT NULL,
    "period" "MandatePeriod" NOT NULL DEFAULT 'MONTHLY',
    "spentMsatInPeriod" BIGINT NOT NULL DEFAULT 0,
    "periodStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "MandateStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentMandate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PaymentMandate_merchantId_customerRef_idx" ON "PaymentMandate"("merchantId", "customerRef");
CREATE INDEX "PaymentMandate_merchantId_status_idx" ON "PaymentMandate"("merchantId", "status");

ALTER TABLE "PaymentMandate"
  ADD CONSTRAINT "PaymentMandate_maxAmountMsat_positive"
  CHECK ("maxAmountMsat" > 0);

ALTER TABLE "PaymentMandate"
  ADD CONSTRAINT "PaymentMandate_spentMsatInPeriod_nonnegative"
  CHECK ("spentMsatInPeriod" >= 0);

ALTER TABLE "PaymentMandate"
  ADD CONSTRAINT "PaymentMandate_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "mandateId" TEXT,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "nextBillingAt" TIMESTAMP(3) NOT NULL,
    "dunningAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "graceEndsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Subscription_merchantId_status_idx" ON "Subscription"("merchantId", "status");
CREATE INDEX "Subscription_nextBillingAt_idx" ON "Subscription"("nextBillingAt");
CREATE INDEX "Subscription_mandateId_idx" ON "Subscription"("mandateId");

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "BillingPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_mandateId_fkey"
  FOREIGN KEY ("mandateId") REFERENCES "PaymentMandate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "SubscriptionCycle" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "paymentIntentId" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "nwcAttempted" BOOLEAN NOT NULL DEFAULT false,
    "nwcSucceeded" BOOLEAN NOT NULL DEFAULT false,
    "invoiceFallback" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionCycle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SubscriptionCycle_subscriptionId_periodStart_idx" ON "SubscriptionCycle"("subscriptionId", "periodStart");
CREATE INDEX "SubscriptionCycle_paymentIntentId_idx" ON "SubscriptionCycle"("paymentIntentId");

ALTER TABLE "SubscriptionCycle"
  ADD CONSTRAINT "SubscriptionCycle_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InstallmentPlan" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "planId" TEXT,
    "customerRef" TEXT NOT NULL,
    "status" "InstallmentPlanStatus" NOT NULL DEFAULT 'OPEN',
    "targetAmountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "fxPolicy" "FxPolicy" NOT NULL DEFAULT 'FIAT_PEGGED_DYNAMIC',
    "targetMsat" BIGINT NOT NULL,
    "paidMsat" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "overpaidMsat" BIGINT NOT NULL DEFAULT 0,
    "feeMsatAccrued" BIGINT NOT NULL DEFAULT 0,
    "feeBps" INTEGER NOT NULL DEFAULT 50,
    "expiresAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstallmentPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InstallmentPlan_merchantId_idempotencyKey_key" ON "InstallmentPlan"("merchantId", "idempotencyKey");
CREATE INDEX "InstallmentPlan_merchantId_status_idx" ON "InstallmentPlan"("merchantId", "status");
CREATE INDEX "InstallmentPlan_expiresAt_idx" ON "InstallmentPlan"("expiresAt");

ALTER TABLE "InstallmentPlan"
  ADD CONSTRAINT "InstallmentPlan_target_nonnegative"
  CHECK ("targetAmountMinor" >= 0 AND "targetMsat" >= 0 AND "paidMsat" >= 0 AND "paidMinor" >= 0 AND "overpaidMsat" >= 0 AND "feeMsatAccrued" >= 0);

ALTER TABLE "InstallmentPlan"
  ADD CONSTRAINT "InstallmentPlan_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InstallmentPlan"
  ADD CONSTRAINT "InstallmentPlan_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "BillingPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "InstallmentPayment" (
    "id" TEXT NOT NULL,
    "installmentPlanId" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "amountMinor" BIGINT,
    "amountMsat" BIGINT NOT NULL,
    "feeMsat" BIGINT NOT NULL DEFAULT 0,
    "settled" BOOLEAN NOT NULL DEFAULT false,
    "settledAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstallmentPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InstallmentPayment_idempotencyKey_key" ON "InstallmentPayment"("idempotencyKey");
CREATE INDEX "InstallmentPayment_installmentPlanId_idx" ON "InstallmentPayment"("installmentPlanId");
CREATE INDEX "InstallmentPayment_paymentIntentId_idx" ON "InstallmentPayment"("paymentIntentId");

ALTER TABLE "InstallmentPayment"
  ADD CONSTRAINT "InstallmentPayment_amountMsat_positive"
  CHECK ("amountMsat" > 0 AND "feeMsat" >= 0);

ALTER TABLE "InstallmentPayment"
  ADD CONSTRAINT "InstallmentPayment_installmentPlanId_fkey"
  FOREIGN KEY ("installmentPlanId") REFERENCES "InstallmentPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
