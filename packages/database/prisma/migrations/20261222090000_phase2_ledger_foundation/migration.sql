-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'QUOTED', 'PAYMENT_READY', 'PAYMENT_DETECTED', 'CONFIRMING', 'PARTIALLY_PAID', 'PAID', 'ACCOUNTED', 'UNDERPAID', 'EXPIRED', 'FAILED', 'REPLACED');

-- CreateEnum
CREATE TYPE "FeeMode" AS ENUM ('CUSTOMER_PAYS', 'MERCHANT_PAYS');

-- CreateEnum
CREATE TYPE "PaymentRail" AS ENUM ('ONCHAIN', 'LIGHTNING', 'AUTO');

-- CreateEnum
CREATE TYPE "LightningFeeStrategy" AS ENUM ('TWO_STEP_CUSTOMER', 'MERCHANT_PAID_PERIODIC');

-- CreateEnum
CREATE TYPE "MerchantUserRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "OutputScriptType" AS ENUM ('P2PKH', 'P2WPKH', 'P2WSH', 'P2TR');

-- CreateEnum
CREATE TYPE "LegSettlementStatus" AS ENUM ('PENDING', 'DETECTED', 'CONFIRMING', 'SETTLED', 'FAILED', 'FEE_OBLIGATION_RECORDED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "FeeObligationStatus" AS ENUM ('OPEN', 'INVOICED', 'PAID', 'CANCELLED', 'WRITTEN_OFF');

-- CreateEnum
CREATE TYPE "FeeObligationReason" AS ENUM ('ONCHAIN_FEE_SUB_DUST', 'ONCHAIN_WALLET_NO_MULTI_OUTPUT', 'LIGHTNING_MERCHANT_PAID_PERIODIC', 'MERCHANT_PAYS_POLICY');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE', 'CONTROL');

-- CreateEnum
CREATE TYPE "CustodyScope" AS ENUM ('MERCHANT_NON_CUSTODIAL', 'PLATFORM_FEE', 'PLATFORM_CONTROL');

-- CreateEnum
CREATE TYPE "LedgerDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "ReconciliationRunStatus" AS ENUM ('RUNNING', 'CLEAN', 'DISCREPANCIES_FOUND', 'FAILED');

-- CreateEnum
CREATE TYPE "ReconciliationDiscrepancyStatus" AS ENUM ('OPEN', 'RESOLVED', 'IGNORED');

-- CreateTable
CREATE TABLE "Merchant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantUser" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "MerchantUserRole" NOT NULL DEFAULT 'MEMBER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "scopes" TEXT[],
    "isLive" BOOLEAN NOT NULL DEFAULT false,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantWalletConfig" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "onchainDescriptor" TEXT,
    "onchainNetwork" TEXT DEFAULT 'regtest',
    "preferredScriptType" "OutputScriptType" DEFAULT 'P2WPKH',
    "derivationIndex" INTEGER NOT NULL DEFAULT 0,
    "lightningNodePubkey" TEXT,
    "lightningEndpoint" TEXT,
    "lightningTlsCertFingerprint" TEXT,
    "lightningSecretRef" TEXT,
    "lightningImplementation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantWalletConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentIntent" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "rail" "PaymentRail" NOT NULL DEFAULT 'AUTO',
    "feeMode" "FeeMode" NOT NULL DEFAULT 'CUSTOMER_PAYS',
    "lightningFeeStrategy" "LightningFeeStrategy" NOT NULL DEFAULT 'MERCHANT_PAID_PERIODIC',
    "merchantAmountSats" BIGINT NOT NULL,
    "feeAmountSats" BIGINT NOT NULL,
    "totalAmountSats" BIGINT NOT NULL,
    "feeBps" INTEGER NOT NULL DEFAULT 50,
    "merchantPaymentStatus" "LegSettlementStatus" NOT NULL DEFAULT 'PENDING',
    "feePaymentStatus" "LegSettlementStatus" NOT NULL DEFAULT 'PENDING',
    "settlementStatus" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "fiatAmountMinor" BIGINT,
    "fiatCurrency" TEXT,
    "exchangeRateMinorPerBtc" BIGINT,
    "quoteId" TEXT,
    "quoteExpiresAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "externalOrderId" TEXT,
    "metadata" JSONB,
    "checkoutUrl" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BitcoinPaymentAttempt" (
    "id" TEXT NOT NULL,
    "paymentIntentId" TEXT NOT NULL,
    "merchantAddress" TEXT NOT NULL,
    "merchantDerivationIndex" INTEGER NOT NULL,
    "merchantScriptType" "OutputScriptType" NOT NULL DEFAULT 'P2WPKH',
    "feeAddress" TEXT,
    "feeScriptType" "OutputScriptType" DEFAULT 'P2WPKH',
    "usesMultiOutput" BOOLEAN NOT NULL DEFAULT false,
    "psbtPlanJson" JSONB,
    "feeBelowDust" BOOLEAN NOT NULL DEFAULT false,
    "dustThresholdSats" BIGINT,
    "expectedMerchantSats" BIGINT NOT NULL,
    "expectedFeeSats" BIGINT NOT NULL DEFAULT 0,
    "txid" TEXT,
    "merchantVout" INTEGER,
    "feeVout" INTEGER,
    "merchantReceivedSats" BIGINT,
    "feeReceivedSats" BIGINT,
    "confirmations" INTEGER NOT NULL DEFAULT 0,
    "requiredConfirmations" INTEGER NOT NULL DEFAULT 1,
    "rbfFlag" BOOLEAN NOT NULL DEFAULT false,
    "blockHash" TEXT,
    "blockHeight" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'INSTR_ISSUED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BitcoinPaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LightningPaymentAttempt" (
    "id" TEXT NOT NULL,
    "paymentIntentId" TEXT NOT NULL,
    "paymentRequest" TEXT NOT NULL,
    "paymentHash" TEXT NOT NULL,
    "merchantAmountSats" BIGINT NOT NULL,
    "merchantSettledAt" TIMESTAMP(3),
    "feePaymentRequest" TEXT,
    "feePaymentHash" TEXT,
    "feeAmountSats" BIGINT NOT NULL DEFAULT 0,
    "feeSettledAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'MERCHANT_INVOICE_OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LightningPaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeObligation" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "amountSats" BIGINT NOT NULL,
    "status" "FeeObligationStatus" NOT NULL DEFAULT 'OPEN',
    "reason" "FeeObligationReason" NOT NULL,
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "invoiceRef" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "custodyScope" "CustodyScope" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BTC',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerJournalEntry" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "journalCode" TEXT NOT NULL,
    "description" TEXT,
    "nodeProof" JSONB,
    "reversesEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerJournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerLine" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amountSats" BIGINT NOT NULL,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEndpoint" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "eventTypes" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" TEXT NOT NULL,
    "webhookEndpointId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "statusCode" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lastError" TEXT,
    "evidenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT,
    "responseJson" JSONB,
    "statusCode" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT,
    "merchantUserId" TEXT,
    "paymentIntentId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationRun" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT,
    "status" "ReconciliationRunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "summary" JSONB,

    CONSTRAINT "ReconciliationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationDiscrepancy" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "kind" TEXT NOT NULL,
    "expectedJson" JSONB,
    "observedJson" JSONB,
    "status" "ReconciliationDiscrepancyStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "ReconciliationDiscrepancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Merchant_slug_key" ON "Merchant"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantUser_email_key" ON "MerchantUser"("email");

-- CreateIndex
CREATE INDEX "MerchantUser_merchantId_idx" ON "MerchantUser"("merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "ApiKey_merchantId_idx" ON "ApiKey"("merchantId");

-- CreateIndex
CREATE INDEX "ApiKey_prefix_idx" ON "ApiKey"("prefix");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantWalletConfig_merchantId_key" ON "MerchantWalletConfig"("merchantId");

-- CreateIndex
CREATE INDEX "PaymentIntent_status_idx" ON "PaymentIntent"("status");

-- CreateIndex
CREATE INDEX "PaymentIntent_externalOrderId_idx" ON "PaymentIntent"("externalOrderId");

-- CreateIndex
CREATE INDEX "PaymentIntent_expiresAt_idx" ON "PaymentIntent"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_merchantId_idempotencyKey_key" ON "PaymentIntent"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "BitcoinPaymentAttempt_paymentIntentId_idx" ON "BitcoinPaymentAttempt"("paymentIntentId");

-- CreateIndex
CREATE INDEX "BitcoinPaymentAttempt_txid_idx" ON "BitcoinPaymentAttempt"("txid");

-- CreateIndex
CREATE INDEX "BitcoinPaymentAttempt_merchantAddress_idx" ON "BitcoinPaymentAttempt"("merchantAddress");

-- CreateIndex
CREATE INDEX "LightningPaymentAttempt_paymentIntentId_idx" ON "LightningPaymentAttempt"("paymentIntentId");

-- CreateIndex
CREATE INDEX "LightningPaymentAttempt_feePaymentHash_idx" ON "LightningPaymentAttempt"("feePaymentHash");

-- CreateIndex
CREATE UNIQUE INDEX "LightningPaymentAttempt_paymentHash_key" ON "LightningPaymentAttempt"("paymentHash");

-- CreateIndex
CREATE INDEX "FeeObligation_merchantId_status_idx" ON "FeeObligation"("merchantId", "status");

-- CreateIndex
CREATE INDEX "FeeObligation_paymentIntentId_idx" ON "FeeObligation"("paymentIntentId");

-- CreateIndex
CREATE INDEX "LedgerAccount_merchantId_idx" ON "LedgerAccount"("merchantId");

-- CreateIndex
CREATE INDEX "LedgerAccount_custodyScope_idx" ON "LedgerAccount"("custodyScope");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournalEntry_idempotencyKey_key" ON "LedgerJournalEntry"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournalEntry_reversesEntryId_key" ON "LedgerJournalEntry"("reversesEntryId");

-- CreateIndex
CREATE INDEX "LedgerJournalEntry_createdAt_idx" ON "LedgerJournalEntry"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournalEntry_paymentIntentId_journalCode_key" ON "LedgerJournalEntry"("paymentIntentId", "journalCode");

-- CreateIndex
CREATE INDEX "LedgerLine_journalEntryId_idx" ON "LedgerLine"("journalEntryId");

-- CreateIndex
CREATE INDEX "LedgerLine_accountId_idx" ON "LedgerLine"("accountId");

-- CreateIndex
CREATE INDEX "WebhookEndpoint_merchantId_idx" ON "WebhookEndpoint"("merchantId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_status_nextAttemptAt_idx" ON "WebhookDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookDelivery_webhookEndpointId_eventType_evidenceId_key" ON "WebhookDelivery"("webhookEndpointId", "eventType", "evidenceId");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_scope_key_key" ON "IdempotencyRecord"("scope", "key");

-- CreateIndex
CREATE INDEX "AuditLog_merchantId_createdAt_idx" ON "AuditLog"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_paymentIntentId_idx" ON "AuditLog"("paymentIntentId");

-- CreateIndex
CREATE INDEX "ReconciliationRun_startedAt_idx" ON "ReconciliationRun"("startedAt");

-- CreateIndex
CREATE INDEX "ReconciliationDiscrepancy_runId_status_idx" ON "ReconciliationDiscrepancy"("runId", "status");

-- CreateIndex
CREATE INDEX "ReconciliationDiscrepancy_paymentIntentId_idx" ON "ReconciliationDiscrepancy"("paymentIntentId");

-- AddForeignKey
ALTER TABLE "MerchantUser" ADD CONSTRAINT "MerchantUser_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantWalletConfig" ADD CONSTRAINT "MerchantWalletConfig_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BitcoinPaymentAttempt" ADD CONSTRAINT "BitcoinPaymentAttempt_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LightningPaymentAttempt" ADD CONSTRAINT "LightningPaymentAttempt_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeObligation" ADD CONSTRAINT "FeeObligation_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeObligation" ADD CONSTRAINT "FeeObligation_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerJournalEntry" ADD CONSTRAINT "LedgerJournalEntry_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerJournalEntry" ADD CONSTRAINT "LedgerJournalEntry_reversesEntryId_fkey" FOREIGN KEY ("reversesEntryId") REFERENCES "LedgerJournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "LedgerJournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_webhookEndpointId_fkey" FOREIGN KEY ("webhookEndpointId") REFERENCES "WebhookEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_merchantUserId_fkey" FOREIGN KEY ("merchantUserId") REFERENCES "MerchantUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRun" ADD CONSTRAINT "ReconciliationRun_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationDiscrepancy" ADD CONSTRAINT "ReconciliationDiscrepancy_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ReconciliationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationDiscrepancy" ADD CONSTRAINT "ReconciliationDiscrepancy_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- =============================================================================
-- Ledger integrity constraints & immutability triggers (Phase 2)
-- =============================================================================

-- amount_sats must be strictly positive on every ledger line
ALTER TABLE "LedgerLine"
  ADD CONSTRAINT "LedgerLine_amountSats_positive"
  CHECK ("amountSats" > 0);

-- Append-only: reject UPDATE and DELETE on LedgerJournalEntry
CREATE OR REPLACE FUNCTION satoshiflow_reject_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'satoshiflow: ledger tables are append-only (refusing % on %)',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER ledger_journal_entry_immutable_update
  BEFORE UPDATE ON "LedgerJournalEntry"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_ledger_mutation();

CREATE TRIGGER ledger_journal_entry_immutable_delete
  BEFORE DELETE ON "LedgerJournalEntry"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_ledger_mutation();

CREATE TRIGGER ledger_line_immutable_update
  BEFORE UPDATE ON "LedgerLine"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_ledger_mutation();

CREATE TRIGGER ledger_line_immutable_delete
  BEFORE DELETE ON "LedgerLine"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_ledger_mutation();

-- Deferrable constraint trigger: SUM(DEBIT) = SUM(CREDIT) per journal at COMMIT
CREATE OR REPLACE FUNCTION satoshiflow_assert_journal_balanced()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  debit_sum  BIGINT;
  credit_sum BIGINT;
  target_id  TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_id := OLD."journalEntryId";
  ELSE
    target_id := NEW."journalEntryId";
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN "direction" = 'DEBIT'  THEN "amountSats" ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN "direction" = 'CREDIT' THEN "amountSats" ELSE 0 END), 0)
  INTO debit_sum, credit_sum
  FROM "LedgerLine"
  WHERE "journalEntryId" = target_id;

  IF debit_sum IS DISTINCT FROM credit_sum THEN
    RAISE EXCEPTION
      'satoshiflow: unbalanced journal % (debits=% credits=%)',
      target_id, debit_sum, credit_sum
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER ledger_line_balanced_journal
  AFTER INSERT OR UPDATE OR DELETE ON "LedgerLine"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_assert_journal_balanced();
