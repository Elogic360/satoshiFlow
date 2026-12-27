import type { HttpClient } from '../http.js';
import type { ListLedgerEntriesResult } from '../types.js';

export class LedgerResource {
  constructor(private readonly http: HttpClient) {}

  async listEntries(options?: {
    cursor?: string;
    limit?: number;
    apiKeyId?: string;
  }): Promise<ListLedgerEntriesResult> {
    const params = new URLSearchParams();
    if (options?.cursor) params.set('cursor', options.cursor);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.apiKeyId) params.set('apiKeyId', options.apiKeyId);
    const qs = params.toString();
    return this.http.request<ListLedgerEntriesResult>({
      method: 'GET',
      path: `/v1/ledger/entries${qs ? `?${qs}` : ''}`,
    });
  }
}
