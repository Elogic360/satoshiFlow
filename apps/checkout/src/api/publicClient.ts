import type { PublicCheckoutView, VerifyPsbtResponse } from '@satoshiflow/sdk-js';

const DEFAULT_BASE = 'http://localhost:3000';

export function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  return (fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_BASE).replace(/\/$/, '');
}

export function checkoutEventsUrl(token: string): string {
  return `${getApiBaseUrl()}/v1/checkout/${encodeURIComponent(token)}/events`;
}

export async function fetchPublicCheckout(token: string): Promise<PublicCheckoutView> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/checkout/${encodeURIComponent(token)}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
  );
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      body.length > 0
        ? `Checkout fetch failed (${response.status}): ${body}`
        : `Checkout fetch failed (${response.status})`,
    );
  }
  return response.json() as Promise<PublicCheckoutView>;
}

export async function verifyPsbtPublic(
  paymentId: string,
  psbt: string,
): Promise<VerifyPsbtResponse> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/payments/${encodeURIComponent(paymentId)}/bitcoin/verify-psbt`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ psbt }),
    },
  );
  const payload = (await response.json().catch(() => ({}))) as VerifyPsbtResponse & {
    message?: string;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(
      payload.error?.message ?? payload.message ?? `PSBT verification failed (${response.status})`,
    );
  }
  return payload;
}