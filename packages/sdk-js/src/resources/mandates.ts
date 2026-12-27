import type { HttpClient } from '../http.js';
import type { CreateMandateInput, Mandate } from '../types.js';

export class MandatesResource {
  constructor(private readonly http: HttpClient) {}

  async create(input: CreateMandateInput): Promise<Mandate> {
    return this.http.request<Mandate>({
      method: 'POST',
      path: '/v1/mandates',
      body: input,
      idempotent: false,
    });
  }

  async list(): Promise<{ data: Mandate[] }> {
    return this.http.request<{ data: Mandate[] }>({
      method: 'GET',
      path: '/v1/mandates',
    });
  }

  async get(id: string): Promise<Mandate> {
    return this.http.request<Mandate>({
      method: 'GET',
      path: `/v1/mandates/${encodeURIComponent(id)}`,
    });
  }

  async revoke(id: string): Promise<Mandate> {
    return this.http.request<Mandate>({
      method: 'POST',
      path: `/v1/mandates/${encodeURIComponent(id)}/revoke`,
      idempotent: false,
    });
  }

  async pause(id: string): Promise<Mandate> {
    return this.http.request<Mandate>({
      method: 'POST',
      path: `/v1/mandates/${encodeURIComponent(id)}/pause`,
      idempotent: false,
    });
  }

  async resume(id: string): Promise<Mandate> {
    return this.http.request<Mandate>({
      method: 'POST',
      path: `/v1/mandates/${encodeURIComponent(id)}/resume`,
      idempotent: false,
    });
  }
}