import { Link, useParams } from 'react-router-dom';
import { BookCover } from '../components/BookCover.js';
import { useCart } from '../cart.js';
import type { Book } from '../types.js';

export function BookDetailPage({
  books,
  onAdded,
}: {
  books: Book[];
  onAdded: () => void;
}) {
  const { sku } = useParams();
  const cart = useCart();
  const book = books.find((b) => b.sku === sku);

  if (!book) {
    return (
      <div className="panel">
        <h1>Book not found</h1>
        <Link to="/">Back to catalogue</Link>
      </div>
    );
  }

  return (
    <section className="detail">
      <BookCover book={book} />
      <div className="panel">
        <p className="muted" style={{ marginTop: 0 }}>
          {book.category} · ISBN {book.isbn} · SKU {book.sku}
        </p>
        <h1>{book.title}</h1>
        <p className="muted">{book.author}</p>
        <p>{book.description}</p>
        <p className="price" style={{ fontSize: '1.2rem' }}>
          {book.priceSats.toLocaleString()} sats · ${book.priceUsd}
        </p>
        <div className="btn-row">
          {book.showcase === 'layaway' ? (
            <Link className="btn btn--primary" to={`/layaway?sku=${book.sku}`}>
              Start layaway
            </Link>
          ) : book.showcase === 'pay_per_chapter' ? (
            <Link className="btn btn--primary" to={`/reader/${book.sku}`}>
              Open reader
            </Link>
          ) : (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                cart.add(book.sku, 1);
                onAdded();
              }}
            >
              Add to cart
            </button>
          )}
          <Link className="btn btn--ghost" to="/">
            Catalogue
          </Link>
        </div>
      </div>
    </section>
  );
}
