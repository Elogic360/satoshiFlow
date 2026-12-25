import type {
  Book,
  CartItem,
  StoreBookClubMembership,
  StoreLayaway,
  StoreOrder,
  StoreReaderPass,
  WebhookAuditEntry,
} from './types.js';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return body;
}

export async function fetchBooks(): Promise<Book[]> {
  const res = await request<{ data: Book[] }>('/api/books');
  return res.data;
}

export async function fetchBook(sku: string): Promise<Book> {
  const res = await request<{ data: Book }>(`/api/books/${encodeURIComponent(sku)}`);
  return res.data;
}

export async function createOrder(input: {
  items: CartItem[];
  customerEmail?: string;
}): Promise<StoreOrder> {
  const res = await request<{ data: StoreOrder }>('/api/orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchOrder(id: string): Promise<StoreOrder> {
  const res = await request<{ data: StoreOrder }>(`/api/orders/${encodeURIComponent(id)}`);
  return res.data;
}

export async function fetchOrders(): Promise<StoreOrder[]> {
  const res = await request<{ data: StoreOrder[] }>('/api/orders');
  return res.data;
}

export async function fetchDownload(id: string): Promise<{
  orderId: string;
  receiptCode: string;
  books: Array<{ sku: string; title: string; downloadToken: string }>;
}> {
  const res = await request<{
    data: {
      orderId: string;
      receiptCode: string;
      books: Array<{ sku: string; title: string; downloadToken: string }>;
    };
  }>(`/api/orders/${encodeURIComponent(id)}/download`);
  return res.data;
}

export async function fetchWebhookLog(): Promise<WebhookAuditEntry[]> {
  const res = await request<{ data: WebhookAuditEntry[] }>('/api/webhooks/log');
  return res.data;
}

export async function subscribeBookClub(input: {
  customerEmail?: string;
  nwcUri?: string;
}): Promise<StoreBookClubMembership> {
  const res = await request<{ data: StoreBookClubMembership }>('/api/book-club/subscribe', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchBookClubMembership(id: string): Promise<StoreBookClubMembership> {
  const res = await request<{ data: StoreBookClubMembership }>(
    `/api/book-club/memberships/${encodeURIComponent(id)}`,
  );
  return res.data;
}

export async function renewBookClubMembership(id: string): Promise<StoreBookClubMembership> {
  const res = await request<{ data: StoreBookClubMembership }>(
    `/api/book-club/memberships/${encodeURIComponent(id)}/renew`,
    { method: 'POST', body: '{}' },
  );
  return res.data;
}

export async function startLayaway(input: { sku: string }): Promise<StoreLayaway> {
  const res = await request<{ data: StoreLayaway }>('/api/layaway', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchLayaway(id: string): Promise<StoreLayaway> {
  const res = await request<{ data: StoreLayaway }>(`/api/layaway/${encodeURIComponent(id)}`);
  return res.data;
}

export async function payLayawayPartial(
  id: string,
  amountUsd: number,
): Promise<{ layaway: StoreLayaway; checkoutUrl: string }> {
  const res = await request<{ data: { layaway: StoreLayaway; checkoutUrl: string } }>(
    `/api/layaway/${encodeURIComponent(id)}/pay`,
    { method: 'POST', body: JSON.stringify({ amountUsd }) },
  );
  return res.data;
}

export async function startReaderSession(customerRef?: string): Promise<StoreReaderPass> {
  const res = await request<{ data: StoreReaderPass }>('/api/reader/session', {
    method: 'POST',
    body: JSON.stringify(customerRef ? { customerRef } : {}),
  });
  return res.data;
}

export async function topupReader(
  customerRef: string,
  amountSats: string,
): Promise<{ pass: StoreReaderPass; checkoutUrl: string }> {
  const res = await request<{ data: { pass: StoreReaderPass; checkoutUrl: string } }>(
    '/api/reader/topup',
    { method: 'POST', body: JSON.stringify({ customerRef, amountSats }) },
  );
  return res.data;
}

export async function readChapter(
  customerRef: string,
  sku: string,
  chapterId: string,
): Promise<{
  pass: StoreReaderPass;
  chapterTitle: string;
  debitedMsats: string;
  replay: boolean;
}> {
  const res = await request<{
    data: {
      pass: StoreReaderPass;
      chapterTitle: string;
      debitedMsats: string;
      replay: boolean;
    };
  }>('/api/reader/read', {
    method: 'POST',
    body: JSON.stringify({ customerRef, sku, chapterId }),
  });
  return res.data;
}
