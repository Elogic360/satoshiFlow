import { z } from 'zod';

const storeEnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4010),
  SATOSHIFLOW_API_URL: z.string().url().default('http://localhost:3000'),
  SATOSHIFLOW_API_KEY: z.string().min(1).default('sf_test_dev_placeholder'),
  SATOSHIFLOW_WEBHOOK_SECRET: z.string().min(1).default('whsec_dev_placeholder'),
  SATOSHIFLOW_CHECKOUT_BASE_URL: z.string().url().default('http://localhost:5173'),
  SATOSHI_STORE_PUBLIC_URL: z.string().url().default('http://localhost:4010'),
  SATOSHI_STORE_DATA_FILE: z.string().optional(),
  WEBHOOK_REPLAY_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),
  SATOSHIFLOW_BOOK_CLUB_PLAN_ID: z.string().optional(),
});

export type StoreConfig = z.infer<typeof storeEnvSchema>;

export function loadStoreConfig(
  source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): StoreConfig {
  return storeEnvSchema.parse(source);
}
