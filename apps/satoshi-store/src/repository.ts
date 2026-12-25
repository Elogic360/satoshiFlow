import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  StoreBookClubMembership,
  StoreLayaway,
  StoreOrder,
  StoreReaderPass,
  WebhookAuditEntry,
} from './types.js';

interface PersistShape {
  orders: StoreOrder[];
  webhookEvents: string[];
  webhookAudit: WebhookAuditEntry[];
  bookClubMemberships: StoreBookClubMembership[];
  bookClubPlanId: string | null;
  layaways: StoreLayaway[];
  readerPasses: StoreReaderPass[];
}

/**
 * Isolated merchant persistence. Never touches SatoshiFlow PostgreSQL.
 * In-memory by default; optional JSON file for local demos.
 */
export class StoreRepository {
  private orders = new Map<string, StoreOrder>();
  private processedEventIds = new Set<string>();
  private webhookAudit: WebhookAuditEntry[] = [];
  private bookClubMemberships = new Map<string, StoreBookClubMembership>();
  private bookClubPlanId: string | null = null;
  private layaways = new Map<string, StoreLayaway>();
  private readerPasses = new Map<string, StoreReaderPass>();
  private readonly dataFile: string | null;

  constructor(dataFile?: string | null) {
    this.dataFile = dataFile ?? null;
    if (this.dataFile) {
      this.loadFromDisk();
    }
  }

  createOrderId(): string {
    return `ord_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }

  saveOrder(order: StoreOrder): StoreOrder {
    const copy = structuredClone(order);
    this.orders.set(copy.id, copy);
    this.persist();
    return structuredClone(copy);
  }

  getOrder(id: string): StoreOrder | undefined {
    const order = this.orders.get(id);
    return order ? structuredClone(order) : undefined;
  }

  findOrderByPaymentIntentId(paymentIntentId: string): StoreOrder | undefined {
    for (const order of this.orders.values()) {
      if (order.paymentIntentId === paymentIntentId) {
        return structuredClone(order);
      }
    }
    return undefined;
  }

  listOrders(): StoreOrder[] {
    return [...this.orders.values()]
      .map((order) => structuredClone(order))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.processedEventIds.has(eventId);
  }

  markEventProcessed(eventId: string): void {
    this.processedEventIds.add(eventId);
    this.persist();
  }

  appendWebhookAudit(entry: Omit<WebhookAuditEntry, 'id' | 'receivedAt'> & { id?: string }): WebhookAuditEntry {
    const full: WebhookAuditEntry = {
      id: entry.id ?? `aud_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      eventId: entry.eventId,
      eventType: entry.eventType,
      paymentIntentId: entry.paymentIntentId,
      orderId: entry.orderId,
      accepted: entry.accepted,
      duplicate: entry.duplicate,
      detail: entry.detail,
      receivedAt: new Date().toISOString(),
    };
    this.webhookAudit.unshift(full);
    if (this.webhookAudit.length > 500) {
      this.webhookAudit.length = 500;
    }
    this.persist();
    return structuredClone(full);
  }

  listWebhookAudit(limit = 100): WebhookAuditEntry[] {
    return this.webhookAudit.slice(0, limit).map((entry) => structuredClone(entry));
  }

  createBookClubMembershipId(): string {
    return `club_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  saveBookClubMembership(membership: StoreBookClubMembership): StoreBookClubMembership {
    const copy = structuredClone(membership);
    this.bookClubMemberships.set(copy.id, copy);
    this.persist();
    return structuredClone(copy);
  }

  getBookClubMembership(id: string): StoreBookClubMembership | undefined {
    const item = this.bookClubMemberships.get(id);
    return item ? structuredClone(item) : undefined;
  }

  listBookClubMemberships(): StoreBookClubMembership[] {
    return [...this.bookClubMemberships.values()].map((m) => structuredClone(m));
  }

  findBookClubBySubscriptionId(subscriptionId: string): StoreBookClubMembership | undefined {
    for (const membership of this.bookClubMemberships.values()) {
      if (membership.subscriptionId === subscriptionId) {
        return structuredClone(membership);
      }
    }
    return undefined;
  }

  getBookClubPlanId(): string | null {
    return this.bookClubPlanId;
  }

  setBookClubPlanId(planId: string): void {
    this.bookClubPlanId = planId;
    this.persist();
  }

  createLayawayId(): string {
    return `lay_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  saveLayaway(layaway: StoreLayaway): StoreLayaway {
    const copy = structuredClone(layaway);
    this.layaways.set(copy.id, copy);
    this.persist();
    return structuredClone(copy);
  }

  getLayaway(id: string): StoreLayaway | undefined {
    const item = this.layaways.get(id);
    return item ? structuredClone(item) : undefined;
  }

  listLayaways(): StoreLayaway[] {
    return [...this.layaways.values()].map((l) => structuredClone(l));
  }

  findLayawayByInstallmentPlanId(planId: string): StoreLayaway | undefined {
    for (const layaway of this.layaways.values()) {
      if (layaway.installmentPlanId === planId) {
        return structuredClone(layaway);
      }
    }
    return undefined;
  }

  saveReaderPass(pass: StoreReaderPass): StoreReaderPass {
    const copy = structuredClone(pass);
    this.readerPasses.set(copy.customerRef, copy);
    this.persist();
    return structuredClone(copy);
  }

  getReaderPass(customerRef: string): StoreReaderPass | undefined {
    const pass = this.readerPasses.get(customerRef);
    return pass ? structuredClone(pass) : undefined;
  }

  clear(): void {
    this.orders.clear();
    this.processedEventIds.clear();
    this.webhookAudit = [];
    this.bookClubMemberships.clear();
    this.bookClubPlanId = null;
    this.layaways.clear();
    this.readerPasses.clear();
    this.persist();
  }

  private loadFromDisk(): void {
    if (!this.dataFile || !existsSync(this.dataFile)) {
      return;
    }
    try {
      const raw = readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw) as PersistShape;
      for (const order of parsed.orders ?? []) {
        this.orders.set(order.id, order);
      }
      for (const eventId of parsed.webhookEvents ?? []) {
        this.processedEventIds.add(eventId);
      }
      this.webhookAudit = parsed.webhookAudit ?? [];
      for (const membership of parsed.bookClubMemberships ?? []) {
        this.bookClubMemberships.set(membership.id, membership);
      }
      this.bookClubPlanId = parsed.bookClubPlanId ?? null;
      for (const layaway of parsed.layaways ?? []) {
        this.layaways.set(layaway.id, layaway);
      }
      for (const pass of parsed.readerPasses ?? []) {
        this.readerPasses.set(pass.customerRef, pass);
      }
    } catch {
      // Corrupt file — start clean rather than crash the merchant app.
      this.orders.clear();
      this.processedEventIds.clear();
      this.webhookAudit = [];
    }
  }

  private persist(): void {
    if (!this.dataFile) {
      return;
    }
    mkdirSync(dirname(this.dataFile), { recursive: true });
    const payload: PersistShape = {
      orders: [...this.orders.values()],
      webhookEvents: [...this.processedEventIds],
      webhookAudit: this.webhookAudit,
      bookClubMemberships: [...this.bookClubMemberships.values()],
      bookClubPlanId: this.bookClubPlanId,
      layaways: [...this.layaways.values()],
      readerPasses: [...this.readerPasses.values()],
    };
    writeFileSync(this.dataFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }
}
