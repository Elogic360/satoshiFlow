import { SatoshiFlowError } from '@satoshiflow/contracts';
import { msatsToSatsFloor, satsToMsats } from '@satoshiflow/money';
import type {
  CreateMicroCreditAccountRequest,
  CreateMicroCreditTopupRequest,
  DebitMicroCreditRequest,
  PaymentResponse,
} from '@satoshiflow/validation';
import type {
  ApiKeyAttributionFields,
  AppStore,
  MicroCreditAccountRecord,
  MicroCreditLedgerEntryRecord,
} from '../store/types.js';
import { UNATTRIBUTED_API_KEY } from '../lib/api-key-attribution.js';
import type { PaymentService } from './payments.js';

export interface MicroCreditAccountResponse {
  id: string;
  customer_ref: string;
  balance_msats: string;
  balance_sats: string;
  remainder_msats: string;
  total_credited_msats: string;
  total_debited_msats: string;
  created_at: string;
  updated_at: string;
  recent_entries?: MicroCreditEntryResponse[];
}

export interface MicroCreditEntryResponse {
  id: string;
  direction: 'CREDIT' | 'DEBIT';
  amount_msats: string;
  idempotency_key: string;
  payment_intent_id: string | null;
  memo: string | null;
  created_at: string;
}

export interface MicroCreditTopupResponse {
  account_id: string;
  payment: PaymentResponse;
  amount_sats: string;
  amount_msats: string;
  credited: false;
  message: string;
}

export interface MicroCreditDebitResponse {
  account: MicroCreditAccountResponse;
  entry: MicroCreditEntryResponse;
  replay: boolean;
}

export class MicroCreditService {
  constructor(
    private readonly store: AppStore,
    private readonly payments: PaymentService,
  ) {}

  async createOrGetAccount(
    merchantId: string,
    input: CreateMicroCreditAccountRequest,
    attribution: ApiKeyAttributionFields = UNATTRIBUTED_API_KEY,
  ): Promise<MicroCreditAccountResponse> {
    const account = await this.store.upsertMicroCreditAccount({
      merchantId,
      customerRef: input.customerRef,
      apiKeyId: attribution.apiKeyId,
      apiKeyLabel: attribution.apiKeyLabel,
      apiKeyBusinessName: attribution.apiKeyBusinessName,
    });
    return toAccountResponse(account);
  }

  async listAccounts(
    merchantId: string,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditAccountResponse[]> {
    const accounts = await this.store.listMicroCreditAccounts(merchantId, options);
    return accounts.map((account) => toAccountResponse(account));
  }

  async getAccount(
    merchantId: string,
    accountId: string,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditAccountResponse> {
    const account = await this.requireAccount(merchantId, accountId, options?.apiKeyId);
    const entries = await this.store.listMicroCreditEntries(account.id, 20);
    return toAccountResponse(account, entries);
  }

  /**
   * Creates a real Lightning Payment Intent for top-up.
   * NEVER credits balanceMsats here — credit only when the intent reaches PAID.
   */
  async createTopup(
    merchantId: string,
    accountId: string,
    input: CreateMicroCreditTopupRequest,
    idempotencyKey: string,
    attribution?: ApiKeyAttributionFields,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditTopupResponse> {
    const account = await this.requireAccount(merchantId, accountId, options?.apiKeyId);
    const amountSats = BigInt(input.amountSats);
    const amountMsats = satsToMsats(amountSats);

    const payment = await this.payments.create(
      merchantId,
      {
        amountSats: amountSats.toString(),
        currency: 'BTC',
        railPreference: 'LIGHTNING',
        feeMode: 'MERCHANT_PAYS',
        lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
        walletSupportsMultiOutput: true,
        metadata: {
          microCreditAccountId: account.id,
          microCreditTopupMsats: amountMsats.toString(),
          ...(input.memo ? { microCreditMemo: input.memo } : {}),
        },
        externalOrderId: `microcredit-topup:${account.id}:${idempotencyKey}`,
      },
      idempotencyKey,
      attribution ?? {
        apiKeyId: account.apiKeyId,
        apiKeyLabel: account.apiKeyLabel,
        apiKeyBusinessName: account.apiKeyBusinessName,
      },
    );

    await this.store.createMicroCreditPendingTopup({
      accountId: account.id,
      merchantId,
      paymentIntentId: payment.id,
      amountMsats,
    });

    return {
      account_id: account.id,
      payment,
      amount_sats: amountSats.toString(),
      amount_msats: amountMsats.toString(),
      credited: false,
      message:
        'Top-up Payment Intent created. balance_msats is credited only after node-verified PAID settlement.',
    };
  }

  async debit(
    merchantId: string,
    accountId: string,
    input: DebitMicroCreditRequest,
    idempotencyKey: string,
    options?: { apiKeyId?: string },
  ): Promise<MicroCreditDebitResponse> {
    const amountMsats = BigInt(input.amountMsats);
    const account = await this.requireAccount(merchantId, accountId, options?.apiKeyId);

    const result = await this.store.debitMicroCredit({
      merchantId,
      accountId,
      amountMsats,
      idempotencyKey,
      paymentIntentId: input.paymentIntentId ?? null,
      memo: input.memo ?? null,
    });

    if (!result) {
      const challenge = buildL402Challenge({
        accountId: account.id,
        balanceMsats: account.balanceMsats,
        requiredMsats: amountMsats,
      });
      throw new SatoshiFlowError({
        code: 'PAYMENT_REQUIRED',
        message: 'Insufficient micro-credit balance',
        statusCode: 402,
        headers: {
          'WWW-Authenticate': challenge,
        },
        details: {
          account_id: account.id,
          balance_msats: account.balanceMsats.toString(),
          required_msats: amountMsats.toString(),
          topup_path: `/v1/microcredits/accounts/${account.id}/topup`,
        },
      });
    }

    return {
      account: toAccountResponse(result.account),
      entry: toEntryResponse(result.entry),
      replay: result.replay,
    };
  }

  private async requireAccount(
    merchantId: string,
    accountId: string,
    apiKeyId?: string,
  ): Promise<MicroCreditAccountRecord> {
    const account = await this.store.getMicroCreditAccount(merchantId, accountId);
    if (!account || (apiKeyId && account.apiKeyId !== apiKeyId)) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Micro-credit account not found' });
    }
    return account;
  }
}

export function toAccountResponse(
  account: MicroCreditAccountRecord,
  entries?: MicroCreditLedgerEntryRecord[],
): MicroCreditAccountResponse {
  const { sats, remainderMsats } = msatsToSatsFloor(account.balanceMsats);
  const response: MicroCreditAccountResponse = {
    id: account.id,
    customer_ref: account.customerRef,
    balance_msats: account.balanceMsats.toString(),
    balance_sats: sats.toString(),
    remainder_msats: remainderMsats.toString(),
    total_credited_msats: account.totalCreditedMsats.toString(),
    total_debited_msats: account.totalDebitedMsats.toString(),
    created_at: account.createdAt.toISOString(),
    updated_at: account.updatedAt.toISOString(),
  };
  if (entries) {
    response.recent_entries = entries.map(toEntryResponse);
  }
  return response;
}

export function toEntryResponse(entry: MicroCreditLedgerEntryRecord): MicroCreditEntryResponse {
  return {
    id: entry.id,
    direction: entry.direction,
    amount_msats: entry.amountMsats.toString(),
    idempotency_key: entry.idempotencyKey,
    payment_intent_id: entry.paymentIntentId,
    memo: entry.memo,
    created_at: entry.createdAt.toISOString(),
  };
}

export function buildL402Challenge(input: {
  accountId: string;
  balanceMsats: bigint;
  requiredMsats: bigint;
}): string {
  return [
    'L402',
    'realm="satoshiflow"',
    'error="insufficient_balance"',
    `account_id="${input.accountId}"`,
    `balance_msats="${input.balanceMsats.toString()}"`,
    `required_msats="${input.requiredMsats.toString()}"`,
    `topup="/v1/microcredits/accounts/${input.accountId}/topup"`,
  ].join(' ');
}

