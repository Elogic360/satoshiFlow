import { buildStoreApp } from './app.js';
import { loadStoreConfig } from './config.js';

export { buildStoreApp } from './app.js';
export { loadStoreConfig } from './config.js';
export { listBooks, getBookBySku, BOOK_CATALOGUE } from './catalogue.js';
export { StoreRepository } from './repository.js';
export { OrderService, StoreHttpError } from './orders.js';
export { WebhookService } from './webhooks.js';
export { canTransitionOrder, statusFromWebhookEvent } from './order-state.js';
export type {
  Book,
  CartLine,
  CreateOrderInput,
  OrderLine,
  OrderStatus,
  StoreOrder,
  WebhookAuditEntry,
} from './types.js';

export const SATOSHI_STORE_APP = '@satoshiflow/satoshi-store' as const;

export async function startStoreServer(): Promise<void> {
  const config = loadStoreConfig();
  const app = await buildStoreApp({ config, logger: true, serveStatic: true });
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  app.log.info(
    `Satoshi Store listening on :${config.PORT} (public ${config.SATOSHI_STORE_PUBLIC_URL})`,
  );
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('src/index.ts') || entry.endsWith('dist/index.js')) {
  startStoreServer().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
