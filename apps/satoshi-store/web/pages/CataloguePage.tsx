import { Link } from 'react-router-dom';
import { BookCover } from '../components/BookCover.js';
import type { Book } from '../types.js';

export function CataloguePage({ books }: { books: Book[] }) {
  return (
    <section>
      <div className="hero-store">
        <h1>Satoshi Store</h1>
        <p>
          A curated bookshop for Bitcoin, Lightning, distributed systems, and FinTech.
          Checkout settles through SatoshiFlow — orders unlock only after a verified webhook.
        </p>
      </div>
      <div className="grid-books">
        {books.map((book) => (
          <Link key={book.sku} className="book-tile" to={`/books/${book.sku}`}>
            <BookCover book={book} />
            <div className="book-tile__info">
              <h2>{book.title}</h2>
              <p>{book.author}</p>
              <p className="price">
                {book.priceSats.toLocaleString()} sats · ${book.priceUsd}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
