import { customerPaysTotalSats } from '@satoshiflow/shared';

export interface QuoteDraft {
  merchantSats: bigint;
  feeSats: bigint;
  customerTotalSats: bigint;
  feeBps: number;
}

export function buildCustomerPaysQuote(merchantSats: bigint, feeBps: number): QuoteDraft {
  const result = customerPaysTotalSats(merchantSats, feeBps);
  return {
    merchantSats: result.merchantSats,
    feeSats: result.feeSats,
    customerTotalSats: result.customerTotalSats,
    feeBps,
  };
}

export { customerPaysTotalSats };
