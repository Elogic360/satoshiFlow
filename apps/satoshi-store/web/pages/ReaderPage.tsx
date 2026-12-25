import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchBooks, readChapter, startReaderSession, topupReader } from '../api.js';

export function ReaderPage() {
  const { sku = 'serial-lightning-ledger' } = useParams();
  const [books, setBooks] = useState<Awaited<ReturnType<typeof fetchBooks>>>([]);
  const [customerRef, setCustomerRef] = useState<string | null>(
    () => localStorage.getItem('satoshi-store-reader-ref'),
  );
  const [balanceMsats, setBalanceMsats] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const book = books.find((b) => b.sku === sku);

  useEffect(() => {
    fetchBooks().then(setBooks).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (customerRef) {
      return;
    }
    startReaderSession()
      .then((pass) => {
        localStorage.setItem('satoshi-store-reader-ref', pass.customerRef);
        setCustomerRef(pass.customerRef);
        setBalanceMsats(pass.balanceMsats);
        setUnlocked(pass.unlockedChapters ?? []);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not start reader session');
      });
  }, [customerRef]);

  if (!book?.chapters?.length) {
    return (
      <section className="panel">
        <h1>Serial not found</h1>
        <Link to="/">Catalogue</Link>
      </section>
    );
  }

  return (
    <section className="panel showcase">
      <p className="muted" style={{ marginTop: 0 }}>
        L402 micro-credit reader
      </p>
      <h1>{book.title}</h1>
      <p>Balance: {balanceMsats ?? '…'} msats</p>
      <button
        type="button"
        className="btn btn--primary"
        disabled={busy || !customerRef}
        onClick={async () => {
          if (!customerRef) {
            return;
          }
          setBusy(true);
          setError(null);
          try {
            const { checkoutUrl, pass } = await topupReader(customerRef, '5000');
            setBalanceMsats(pass.balanceMsats);
            window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
          } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Top-up failed');
          } finally {
            setBusy(false);
          }
        }}
      >
        Top up 5 000 sats credit
      </button>

      <ul className="chapter-list">
        {book.chapters.map((chapter) => {
          const isOpen = unlocked.includes(chapter.id);
          return (
            <li key={chapter.id} className="chapter-list__item">
              <div>
                <strong>{chapter.title}</strong>
                <p className="muted">{chapter.debitMsats} msats</p>
              </div>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy || isOpen || !customerRef}
                onClick={async () => {
                  if (!customerRef) {
                    return;
                  }
                  setBusy(true);
                  setError(null);
                  try {
                    const result = await readChapter(customerRef, book.sku, chapter.id);
                    setBalanceMsats(result.pass.balanceMsats);
                    setUnlocked(result.pass.unlockedChapters);
                  } catch (err: unknown) {
                    setError(err instanceof Error ? err.message : 'Debit failed');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {isOpen ? 'Unlocked' : 'Read'}
              </button>
            </li>
          );
        })}
      </ul>

      {error && <p className="error">{error}</p>}
      <Link className="btn btn--ghost" to="/">
        Catalogue
      </Link>
    </section>
  );
}