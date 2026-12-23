import type { Book, CartItem, StoreOrder, WebhookAuditEntry } from './types.js';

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
