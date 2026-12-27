-- Phase 12: columns/tables required for Prisma AppStore parity with MemoryStore

ALTER TABLE "PaymentIntent" ADD COLUMN "planKind" TEXT NOT NULL DEFAULT 'DUAL_OUTPUT';
ALTER TABLE "PaymentIntent" ADD COLUMN "feeBelowDust" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PaymentIntent" ADD COLUMN "dustThresholdSats" BIGINT;
ALTER TABLE "PaymentIntent" ADD COLUMN "feeObligationId" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "merchantAddress" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "feeAddress" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "onchainUri" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningMerchantInvoice" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningFeeInvoice" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningMerchantPaymentHash" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningFeePaymentHash" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningMerchantNodePubkey" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "lightningFeeNodePubkey" TEXT;

ALTER TABLE "BitcoinPaymentAttempt" ADD COLUMN "feeDerivationIndex" INTEGER;

ALTER TABLE "LightningPaymentAttempt" ADD COLUMN "merchantNodePubkey" TEXT NOT NULL DEFAULT '';
ALTER TABLE "LightningPaymentAttempt" ADD COLUMN "feeNodePubkey" TEXT;
ALTER TABLE "LightningPaymentAttempt" ADD COLUMN "feeMode" TEXT NOT NULL DEFAULT 'MERCHANT_PAID_PERIODIC';

ALTER TABLE "FeeObligation" ADD COLUMN "settlementPaymentHash" TEXT;

ALTER TABLE "LedgerJournalEntry" ADD COLUMN "merchantId" TEXT;
CREATE INDEX "LedgerJournalEntry_merchantId_createdAt_idx" ON "LedgerJournalEntry"("merchantId", "createdAt");
ALTER TABLE "LedgerJournalEntry"
  ADD CONSTRAINT "LedgerJournalEntry_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MicroCreditPendingTopup" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "paymentIntentId" TEXT NOT NULL,
    "amountMsats" BIGINT NOT NULL,
    "credited" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creditedAt" TIMESTAMP(3),

    CONSTRAINT "MicroCreditPendingTopup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MicroCreditPendingTopup_paymentIntentId_key" ON "MicroCreditPendingTopup"("paymentIntentId");
CREATE INDEX "MicroCreditPendingTopup_merchantId_idx" ON "MicroCreditPendingTopup"("merchantId");

ALTER TABLE "MicroCreditPendingTopup"
  ADD CONSTRAINT "MicroCreditPendingTopup_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "MicroCreditAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MicroCreditPendingTopup"
  ADD CONSTRAINT "MicroCreditPendingTopup_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
