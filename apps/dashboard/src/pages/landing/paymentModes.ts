export type PaymentModeId =
  | 'checkout'
  | 'subscriptions'
  | 'layaway'
  | 'microcredits'
  | 'multirail';

export interface PaymentMode {
  id: PaymentModeId;
  title: string;
  blurb: string;
  detail: string;
  fiatLabel: string;
  cryptoLabel: string;
  merchantShare: string;
  feeShare: string;
  splitMath: string;
  guarantee: string;
  nodes: ReadonlyArray<{ id: string; label: string; kind: 'fiat' | 'route' | 'merchant' | 'fee' | 'rail' }>;
  edges: ReadonlyArray<{ from: string; to: string; label: string; primary?: boolean }>;
}

export const PAYMENT_MODES: readonly PaymentMode[] = [
  {
    id: 'checkout',
    title: 'One-Time Checkout',
    blurb: 'Hosted Bitcoin and Lightning invoices with a 0.5% live fee.',
    detail:
      'Create a payment intent, send the customer to hosted checkout, and settle merchant sats plus the platform fee split without taking custody of keys or coins.',
    fiatLabel: '$10.00 book',
    cryptoLabel: '10,000 sats',
    merchantShare: '9,950 sats (99.5%)',
    feeShare: '50 sats (0.5%)',
    splitMath: '$10.00 → 10,000 sats → 9,950 merchant + 50 fee',
    guarantee: 'Non-custodial: merchant node receives directly; Satomoto Flow never holds keys.',
    nodes: [
      { id: 'customer', label: 'Customer $', kind: 'fiat' },
      { id: 'route', label: 'Atomic Split', kind: 'route' },
      { id: 'merchant', label: 'Merchant ₿', kind: 'merchant' },
      { id: 'fee', label: 'Fee ₿', kind: 'fee' },
    ],
    edges: [
      { from: 'customer', to: 'route', label: '$10 → sats', primary: true },
      { from: 'route', to: 'merchant', label: '99.5%', primary: true },
      { from: 'route', to: 'fee', label: '0.5%' },
    ],
  },
  {
    id: 'subscriptions',
    title: 'Recurring Subscriptions + NWC NIP-47',
    blurb: 'Plans, dunning, and wallet-connect mandates.',
    detail:
      'Bill on DAILY through YEARLY intervals. Attach an NWC NIP-47 mandate with a spend cap and period so renewals can pull from the customer wallet, with invoice fallback and grace windows.',
    fiatLabel: '$9 / month',
    cryptoLabel: 'NWC mandate',
    merchantShare: '99.5% per cycle',
    feeShare: '0.5% per cycle',
    splitMath: '$9.00 renewal → sats quote → 99.5% merchant + 0.5% fee channel',
    guarantee: 'Mandate spends from the customer wallet; Satomoto Flow never custodies funds.',
    nodes: [
      { id: 'customer', label: 'Wallet $', kind: 'fiat' },
      { id: 'nwc', label: 'NWC NIP-47', kind: 'route' },
      { id: 'merchant', label: 'Merchant ₿', kind: 'merchant' },
      { id: 'fee', label: 'Fee ₿', kind: 'fee' },
    ],
    edges: [
      { from: 'customer', to: 'nwc', label: 'mandate', primary: true },
      { from: 'nwc', to: 'merchant', label: '99.5%', primary: true },
      { from: 'nwc', to: 'fee', label: '0.5%' },
    ],
  },
  {
    id: 'layaway',
    title: 'Pay Small Small Layaway',
    blurb: 'Instalments with fiat-pegged or fixed crypto targets.',
    detail:
      'Open a layaway plan, collect partial payments, and track paidMinor against targetAmountMinor. FX policy stays visible: FIXED_CRYPTO_TARGET, FIAT_PEGGED_DYNAMIC, or STABLECOIN_1_TO_1.',
    fiatLabel: '$1 instalment',
    cryptoLabel: 'fiat-pegged sats',
    merchantShare: 'accrues to target',
    feeShare: '0.5% live',
    splitMath: '$1.00 small → sats (FX policy) → partial credit + 0.5% fee',
    guarantee: 'Partial payments settle merchant-direct; balances are accounting, not custody.',
    nodes: [
      { id: 'customer', label: 'Customer $', kind: 'fiat' },
      { id: 'plan', label: 'Layaway Plan', kind: 'route' },
      { id: 'merchant', label: 'Merchant ₿', kind: 'merchant' },
      { id: 'fee', label: 'Fee ₿', kind: 'fee' },
    ],
    edges: [
      { from: 'customer', to: 'plan', label: '$1 small', primary: true },
      { from: 'plan', to: 'merchant', label: 'credit', primary: true },
      { from: 'plan', to: 'fee', label: '0.5%' },
    ],
  },
  {
    id: 'microcredits',
    title: 'L402 Micro-Credits',
    blurb: 'Prepaid millisatoshi balances for metered APIs.',
    detail:
      'Issue L402 challenges, top up prepaid accounts in sats, and debit usage in msats. Balances stay merchant-scoped and never require Satomoto Flow to hold customer keys.',
    fiatLabel: '$0.10 top-up',
    cryptoLabel: 'msat ledger',
    merchantShare: 'merchant-scoped',
    feeShare: '0.5% on top-up',
    splitMath: '$0.10 → sats/msats top-up → L402 debit · 0.5% fee on load',
    guarantee: 'Prepaid credits are merchant-scoped ledger entries — not custodial wallets.',
    nodes: [
      { id: 'customer', label: 'Caller $', kind: 'fiat' },
      { id: 'l402', label: 'L402 Gate', kind: 'route' },
      { id: 'merchant', label: 'API ₿', kind: 'merchant' },
      { id: 'fee', label: 'Fee ₿', kind: 'fee' },
    ],
    edges: [
      { from: 'customer', to: 'l402', label: 'top-up', primary: true },
      { from: 'l402', to: 'merchant', label: 'msat debit', primary: true },
      { from: 'l402', to: 'fee', label: '0.5%' },
    ],
  },
  {
    id: 'multirail',
    title: 'Future Multi-Rail USDT/USDC SettlementRail',
    blurb: 'Same ledger model, additional settlement rails later.',
    detail:
      'The payment engine is rail-shaped. Bitcoin and Lightning ship today; USDT/USDC SettlementRail is the planned expansion that keeps merchant-direct receipts and fee obligations on one journal.',
    fiatLabel: 'USDT / USDC $',
    cryptoLabel: 'SettlementRail → ₿',
    merchantShare: '99.5% direct',
    feeShare: '0.5% fee rail',
    splitMath: 'Stablecoin $ → SettlementRail → merchant ₿ + fee channel',
    guarantee: 'One journal model across rails; custody boundaries stay identical.',
    nodes: [
      { id: 'stable', label: 'USDT/USDC $', kind: 'fiat' },
      { id: 'rail', label: 'SettlementRail', kind: 'rail' },
      { id: 'merchant', label: 'Merchant ₿', kind: 'merchant' },
      { id: 'fee', label: 'Fee ₿', kind: 'fee' },
    ],
    edges: [
      { from: 'stable', to: 'rail', label: 'quote', primary: true },
      { from: 'rail', to: 'merchant', label: '99.5%', primary: true },
      { from: 'rail', to: 'fee', label: '0.5%' },
    ],
  },
] as const;
