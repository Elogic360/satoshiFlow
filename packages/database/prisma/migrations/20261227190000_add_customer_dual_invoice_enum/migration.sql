-- Additive: sync LightningFeeStrategy enum with schema.prisma
ALTER TYPE "LightningFeeStrategy" ADD VALUE IF NOT EXISTS 'CUSTOMER_DUAL_INVOICE';
