import { randomUUID } from 'node:crypto';
import type { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { getBookBySku, getChapter } from './catalogue.js';
import { StoreHttpError } from './orders.js';
import type { StoreRepository } from './repository.js';
import type { StoreReaderPass } from './types.js';

export class ReaderService {
  constructor(
    private readonly repo: StoreRepository,
    private readonly client: SatoshiFlowClient,
    private readonly options: { checkoutBaseUrl: string },
  ) {}

  getPass(customerRef: string): StoreReaderPass | undefined {
    return this.repo.getReaderPass(customerRef);
  }

  async ensureAccount(customerRef?: string): Promise<StoreReaderPass> {
    const ref = customerRef ?? `reader:${randomUUID().slice(0, 12)}`;
    const existing = this.repo.getReaderPass(ref);
    if (existing) {
      return existing;
    }
    const account = await this.client.microcredits.createAccount({ customerRef: ref });
    const now = new Date().toISOString();
    const pass: StoreReaderPass = {
      customerRef: ref,
      microCreditAccountId: account.id,
      balanceMsats: account.balance_msats,
      unlockedChapters: [],
      updatedAt: now,
    };
    return this.repo.saveReaderPass(pass);
  }

  async topup(customerRef: string, amountSats: string): Promise<{
    pass: StoreReaderPass;
    checkoutUrl: string;
  }> {
    const pass = await this.ensureAccount(customerRef);
    const result = await this.client.microcredits.createTopup(pass.microCreditAccountId, {
      amountSats,
      memo: 'Satoshi Store chapter pass',
    });
    const payment = result.payment;
    const checkoutUrl =
      payment.checkout_url ??
      (payment.id
        ? `${trimSlash(this.options.checkoutBaseUrl)}/pay/${payment.id}`
        : null);
    if (!checkoutUrl) {
      throw new StoreHttpError(502, 'Missing top-up checkout URL');
    }
    return { pass, checkoutUrl };
  }

  async readChapter(customerRef: string, sku: string, chapterId: string): Promise<{
    pass: StoreReaderPass;
    chapterTitle: string;
    debitedMsats: string;
    replay: boolean;
  }> {
    const book = getBookBySku(sku);
    if (!book || book.showcase !== 'pay_per_chapter') {
      throw new StoreHttpError(400, 'Invalid serial SKU');
    }
    const chapter = getChapter(sku, chapterId);
    if (!chapter) {
      throw new StoreHttpError(404, 'Chapter not found');
    }

    const pass = await this.ensureAccount(customerRef);
    if (pass.unlockedChapters.includes(chapterId)) {
      return {
        pass,
        chapterTitle: chapter.title,
        debitedMsats: '0',
        replay: true,
      };
    }

    try {
      const debit = await this.client.microcredits.debit(pass.microCreditAccountId, {
        amountMsats: chapter.debitMsats,
        memo: `Chapter: ${chapter.title}`,
        idempotencyKey: `read-${sku}-${chapterId}-${customerRef}`,
      });
      const next: StoreReaderPass = {
        ...pass,
        balanceMsats: debit.account.balance_msats,
        unlockedChapters: [...pass.unlockedChapters, chapterId],
        updatedAt: new Date().toISOString(),
      };
      this.repo.saveReaderPass(next);
      return {
        pass: next,
        chapterTitle: chapter.title,
        debitedMsats: chapter.debitMsats,
        replay: debit.replay,
      };
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'status' in error &&
        (error as { status?: number }).status === 402
      ) {
        throw new StoreHttpError(402, 'Insufficient micro-credit balance — top up to continue');
      }
      throw error;
    }
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/$/, '');
}