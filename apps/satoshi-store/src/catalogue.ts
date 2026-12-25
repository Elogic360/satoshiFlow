import type { Book } from './types.js';

/**
 * Curated digital bookshop catalogue.
 * Prices are demo amounts suitable for regtest (small sat totals).
 */
export const BOOK_CATALOGUE: readonly Book[] = [
  {
    sku: 'btc-mastering-1',
    isbn: '978-1491954386',
    title: 'Mastering Bitcoin',
    author: 'Andreas M. Antonopoulos',
    description:
      'Technical deep dive into Bitcoin: keys, transactions, the blockchain, and mining — written for engineers.',
    category: 'bitcoin',
    coverHue: 28,
    priceUsd: '12.00',
    priceSats: 12_000,
  },
  {
    sku: 'btc-whitepaper',
    isbn: '978-0000000001',
    title: 'Bitcoin: A Peer-to-Peer Electronic Cash System',
    author: 'Satoshi Nakamoto',
    description:
      'The original whitepaper that started it all. Annotated edition for merchants and builders.',
    category: 'bitcoin',
    coverHue: 36,
    priceUsd: '1.00',
    priceSats: 1_000,
  },
  {
    sku: 'btc-programming',
    isbn: '978-1491917902',
    title: 'Programming Bitcoin',
    author: 'Jimmy Song',
    description:
      'Learn Bitcoin from the ground up by implementing transactions, scripts, and blocks in code.',
    category: 'bitcoin',
    coverHue: 18,
    priceUsd: '15.00',
    priceSats: 15_000,
  },
  {
    sku: 'ln-mastering',
    isbn: '978-1492055433',
    title: 'Mastering the Lightning Network',
    author: 'Antonopoulos, Osuntokun & Pickhardt',
    description:
      'Channels, HTLCs, pathfinding, and operational security for Lightning-native commerce.',
    category: 'lightning',
    coverHue: 210,
    priceUsd: '14.00',
    priceSats: 14_000,
  },
  {
    sku: 'ln-bolt-guide',
    isbn: '978-0000000002',
    title: 'BOLT Spec Field Guide',
    author: 'Satoshi Store Editorial',
    description:
      'A practical companion to BOLT invoices, onion routing, and merchant invoice hygiene.',
    category: 'lightning',
    coverHue: 198,
    priceUsd: '8.00',
    priceSats: 8_000,
  },
  {
    sku: 'ds-designing-data',
    isbn: '978-1449373320',
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    description:
      'Replication, partitioning, consensus, and the reliability patterns behind payment ledgers.',
    category: 'distributed-systems',
    coverHue: 265,
    priceUsd: '18.00',
    priceSats: 18_000,
  },
  {
    sku: 'ds-consensus',
    isbn: '978-0000000003',
    title: 'Consensus for Merchants',
    author: 'Satoshi Store Editorial',
    description:
      'Idempotency, outboxes, and exactly-once illusions — applied to webhook-driven fulfillment.',
    category: 'distributed-systems',
    coverHue: 280,
    priceUsd: '9.00',
    priceSats: 9_000,
  },
  {
    sku: 'ft-bitcoin-standard',
    isbn: '978-1119473862',
    title: 'The Bitcoin Standard',
    author: 'Saifedean Ammous',
    description:
      'Monetary history and why hard money matters for commerce — a FinTech primer with teeth.',
    category: 'fintech',
    coverHue: 42,
    priceUsd: '11.00',
    priceSats: 11_000,
  },
  {
    sku: 'ft-payments-rails',
    isbn: '978-0000000004',
    title: 'Modern Payment Rails',
    author: 'Satoshi Store Editorial',
    description:
      'From card acquirers to non-custodial Bitcoin checkout: settlement, fees, and risk.',
    category: 'fintech',
    coverHue: 150,
    priceUsd: '10.00',
    priceSats: 10_000,
  },
  {
    sku: 'layaway-small-book',
    isbn: '978-0000000100',
    title: 'Pay Small, Small — Lightning Layaway Demo',
    author: 'Satoshi Store Editorial',
    description:
      'A $10 digital book funded with arbitrary partials ($1 / $3 / $5). Progress tracks verified settlement; FX badge shows FIAT_PEGGED_DYNAMIC quotes.',
    category: 'fintech',
    coverHue: 120,
    priceUsd: '10.00',
    priceSats: 10_000,
    showcase: 'layaway',
  },
  {
    sku: 'serial-lightning-ledger',
    isbn: '978-0000000200',
    title: 'The Lightning Ledger (Serial)',
    author: 'Satoshi Store Editorial',
    description:
      'Pay-per-chapter micro-credits (L402). Each chapter debits prepaid millisatoshi balance — no fake unlocks.',
    category: 'lightning',
    coverHue: 195,
    priceUsd: '0.00',
    priceSats: 0,
    showcase: 'pay_per_chapter',
    chapters: [
      { id: 'ch-1', title: 'Chapter 1 — Channels Open', debitMsats: '25000' },
      { id: 'ch-2', title: 'Chapter 2 — Routing Fees', debitMsats: '35000' },
      { id: 'ch-3', title: 'Chapter 3 — Merchant Invoices', debitMsats: '50000' },
      { id: 'ch-4', title: 'Chapter 4 — L402 Micropayments', debitMsats: '75000' },
    ],
  },
] as const;

export function listBooks(): Book[] {
  return BOOK_CATALOGUE.map((book) => ({ ...book }));
}

export function getBookBySku(sku: string): Book | undefined {
  const found = BOOK_CATALOGUE.find((book) => book.sku === sku);
  return found ? { ...found } : undefined;
}

export function getChapter(sku: string, chapterId: string) {
  const book = getBookBySku(sku);
  return book?.chapters?.find((chapter) => chapter.id === chapterId);
}
