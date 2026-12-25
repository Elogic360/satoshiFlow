import { describe, expect, it } from 'vitest';
import { BOOK_CATALOGUE, getBookBySku, listBooks } from './catalogue.js';

describe('book catalogue', () => {
  it('lists curated Bitcoin, Lightning, Distributed Systems, and FinTech titles', () => {
    const books = listBooks();
    expect(books.length).toBeGreaterThanOrEqual(8);
    const categories = new Set(books.map((b) => b.category));
    expect(categories.has('bitcoin')).toBe(true);
    expect(categories.has('lightning')).toBe(true);
    expect(categories.has('distributed-systems')).toBe(true);
    expect(categories.has('fintech')).toBe(true);
  });

  it('exposes ISBN/SKU, author, description, cover metadata, and dual pricing', () => {
    for (const book of BOOK_CATALOGUE) {
      expect(book.sku.length).toBeGreaterThan(0);
      expect(book.isbn.length).toBeGreaterThan(0);
      expect(book.author.length).toBeGreaterThan(0);
      expect(book.description.length).toBeGreaterThan(20);
      expect(book.coverHue).toBeGreaterThanOrEqual(0);
      expect(book.priceUsd).toMatch(/^\d+\.\d{2}$/);
      if (book.showcase !== 'pay_per_chapter') {
        expect(book.priceSats).toBeGreaterThan(0);
      }
    }
  });

  it('looks up books by SKU', () => {
    expect(getBookBySku('btc-whitepaper')?.title).toMatch(/Bitcoin/i);
    expect(getBookBySku('missing-sku')).toBeUndefined();
  });
});
