-- Phase 12: per-business API key attribution (additive only)

ALTER TABLE "ApiKey" ADD COLUMN "label" TEXT;
ALTER TABLE "ApiKey" ADD COLUMN "businessName" TEXT;

ALTER TABLE "PaymentIntent" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "PaymentIntent_apiKeyId_idx" ON "PaymentIntent"("apiKeyId");
ALTER TABLE "PaymentIntent"
  ADD CONSTRAINT "PaymentIntent_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FeeObligation" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "FeeObligation" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "FeeObligation" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "FeeObligation_apiKeyId_idx" ON "FeeObligation"("apiKeyId");
ALTER TABLE "FeeObligation"
  ADD CONSTRAINT "FeeObligation_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MicroCreditAccount" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "MicroCreditAccount" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "MicroCreditAccount" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "MicroCreditAccount_apiKeyId_idx" ON "MicroCreditAccount"("apiKeyId");
ALTER TABLE "MicroCreditAccount"
  ADD CONSTRAINT "MicroCreditAccount_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Subscription" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "Subscription_apiKeyId_idx" ON "Subscription"("apiKeyId");
ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "InstallmentPlan" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "InstallmentPlan" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "InstallmentPlan" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "InstallmentPlan_apiKeyId_idx" ON "InstallmentPlan"("apiKeyId");
ALTER TABLE "InstallmentPlan"
  ADD CONSTRAINT "InstallmentPlan_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LedgerJournalEntry" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "LedgerJournalEntry" ADD COLUMN "apiKeyLabel" TEXT;
ALTER TABLE "LedgerJournalEntry" ADD COLUMN "apiKeyBusinessName" TEXT;
CREATE INDEX "LedgerJournalEntry_apiKeyId_idx" ON "LedgerJournalEntry"("apiKeyId");
ALTER TABLE "LedgerJournalEntry"
  ADD CONSTRAINT "LedgerJournalEntry_apiKeyId_fkey"
  FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
