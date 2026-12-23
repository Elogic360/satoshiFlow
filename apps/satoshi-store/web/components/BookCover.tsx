import type { Book } from '../types.js';

export function BookCover({ book }: { book: Book }) {
  const background = `linear-gradient(145deg,
    hsl(${book.coverHue} 42% 28%) 0%,
    hsl(${(book.coverHue + 28) % 360} 55% 18%) 100%)`;

  return (
    <div className="book-cover" style={{ background }} aria-hidden>
      <div className="book-cover__meta">
        <small>{book.category.replace('-', ' ')}</small>
        <strong>{book.title}</strong>
      </div>
    </div>
  );
}
