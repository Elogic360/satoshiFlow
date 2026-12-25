-- Additive millisatoshi fee fields + confirmation floor on PaymentIntent
ALTER TABLE "PaymentIntent" ADD COLUMN IF NOT EXISTS "feeMsats" BIGINT;
ALTER TABLE "PaymentIntent" ADD COLUMN IF NOT EXISTS "requiredConfirmations" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "FeeObligation" ADD COLUMN IF NOT EXISTS "feeMsats" BIGINT;

-- Micro-credit prepaid metering (L402 / AI micropayments)
CREATE TYPE "MicroCreditDirection" AS ENUM ('CREDIT', 'DEBIT');

CREATE TABLE "MicroCreditAccount" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "balanceMsats" BIGINT NOT NULL DEFAULT 0,
    "totalCreditedMsats" BIGINT NOT NULL DEFAULT 0,
    "totalDebitedMsats" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MicroCreditAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MicroCreditAccount_merchantId_customerRef_key" ON "MicroCreditAccount"("merchantId", "customerRef");
CREATE INDEX "MicroCreditAccount_merchantId_idx" ON "MicroCreditAccount"("merchantId");

ALTER TABLE "MicroCreditAccount"
  ADD CONSTRAINT "MicroCreditAccount_balanceMsats_nonnegative"
  CHECK ("balanceMsats" >= 0);

ALTER TABLE "MicroCreditAccount"
  ADD CONSTRAINT "MicroCreditAccount_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MicroCreditLedgerEntry" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "direction" "MicroCreditDirection" NOT NULL,
    "amountMsats" BIGINT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MicroCreditLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MicroCreditLedgerEntry_idempotencyKey_key" ON "MicroCreditLedgerEntry"("idempotencyKey");
CREATE INDEX "MicroCreditLedgerEntry_accountId_createdAt_idx" ON "MicroCreditLedgerEntry"("accountId", "createdAt");
CREATE INDEX "MicroCreditLedgerEntry_paymentIntentId_idx" ON "MicroCreditLedgerEntry"("paymentIntentId");

ALTER TABLE "MicroCreditLedgerEntry"
  ADD CONSTRAINT "MicroCreditLedgerEntry_amountMsats_positive"
  CHECK ("amountMsats" > 0);

ALTER TABLE "MicroCreditLedgerEntry"
  ADD CONSTRAINT "MicroCreditLedgerEntry_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "MicroCreditAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MicroCreditLedgerEntry"
  ADD CONSTRAINT "MicroCreditLedgerEntry_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Append-only: reject UPDATE and DELETE on MicroCreditLedgerEntry
CREATE OR REPLACE FUNCTION satoshiflow_reject_microcredit_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'satoshiflow: micro-credit ledger is append-only (refusing % on %)',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER microcredit_ledger_entry_immutable_update
  BEFORE UPDATE ON "MicroCreditLedgerEntry"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_microcredit_ledger_mutation();

CREATE TRIGGER microcredit_ledger_entry_immutable_delete
  BEFORE DELETE ON "MicroCreditLedgerEntry"
  FOR EACH ROW
  EXECUTE FUNCTION satoshiflow_reject_microcredit_ledger_mutation();
