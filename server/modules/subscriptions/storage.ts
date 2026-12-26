import { randomUUID } from "crypto";
import pg from "pg";
import { ensureSubscriptionSchema } from "./schema";
import type {
  PaymentStatus,
  SubscriptionPayment,
  SubscriptionStatus,
  UserSubscription,
} from "./types";

const { Client } = pg;

export interface LinkTelegramInput {
  userId: string;
  email: string | null;
  telegramChatId: string;
  telegramUsername?: string | null;
  planCode: string;
}

export interface CreatePaymentInput {
  userId: string;
  email: string | null;
  telegramChatId: string;
  telegramUsername?: string | null;
  provider: string;
  planCode: string;
  amountRub: number;
}

export interface SubmitPaymentInput {
  paymentId: string;
  telegramChatId: string;
  receiptNote?: string | null;
  receiptFileId?: string | null;
}

export interface ApprovePaymentStorageResult {
  payment: SubscriptionPayment;
  subscription: UserSubscription;
  alreadyProcessed: boolean;
}

export interface RejectPaymentStorageResult {
  payment: SubscriptionPayment;
  alreadyProcessed: boolean;
}

export interface SubscriptionStore {
  ensureSchema(): Promise<void>;
  getSubscriptionByUserId(userId: string): Promise<UserSubscription | undefined>;
  getSubscriptionByTelegramChatId(telegramChatId: string): Promise<UserSubscription | undefined>;
  linkTelegram(input: LinkTelegramInput): Promise<UserSubscription>;
  createPayment(input: CreatePaymentInput): Promise<SubscriptionPayment>;
  getPayment(paymentId: string): Promise<SubscriptionPayment | undefined>;
  getOpenPaymentForChat(telegramChatId: string): Promise<SubscriptionPayment | undefined>;
  submitPayment(input: SubmitPaymentInput): Promise<SubscriptionPayment>;
  approvePayment(paymentId: string, reviewerChatId: string, durationDays: number, now?: Date): Promise<ApprovePaymentStorageResult>;
  rejectPayment(paymentId: string, reviewerChatId: string, now?: Date): Promise<RejectPaymentStorageResult>;
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export function computeStackedExpiry(currentExpiresAt: Date | null | undefined, now: Date, durationDays: number): Date {
  const base = currentExpiresAt && currentExpiresAt.getTime() > now.getTime() ? currentExpiresAt : now;
  return addDays(base, durationDays);
}

export function isSubscriptionActive(subscription: UserSubscription | undefined, now = new Date()): boolean {
  return !!subscription
    && subscription.status === "active"
    && !!subscription.expiresAt
    && subscription.expiresAt.getTime() > now.getTime();
}

function mapSubscription(row: any): UserSubscription {
  return {
    userId: row.user_id,
    email: row.email ?? null,
    telegramChatId: row.telegram_chat_id ?? null,
    telegramUsername: row.telegram_username ?? null,
    status: (row.status === "active" ? "active" : "expired") as SubscriptionStatus,
    planCode: row.plan_code,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    createdAt: row.created_at ? new Date(row.created_at) : null,
    updatedAt: row.updated_at ? new Date(row.updated_at) : null,
  };
}

function mapPayment(row: any): SubscriptionPayment {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email ?? null,
    telegramChatId: row.telegram_chat_id ?? null,
    telegramUsername: row.telegram_username ?? null,
    provider: row.provider,
    planCode: row.plan_code,
    amountRub: Number(row.amount_rub),
    status: row.status as PaymentStatus,
    receiptNote: row.receipt_note ?? null,
    receiptFileId: row.receipt_file_id ?? null,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at) : null,
    reviewedBy: row.reviewed_by ?? null,
  };
}

export class MemorySubscriptionStore implements SubscriptionStore {
  private subscriptions = new Map<string, UserSubscription>();
  private payments = new Map<string, SubscriptionPayment>();

  async ensureSchema(): Promise<void> {
    return;
  }

  async getSubscriptionByUserId(userId: string): Promise<UserSubscription | undefined> {
    return this.subscriptions.get(userId);
  }

  async getSubscriptionByTelegramChatId(telegramChatId: string): Promise<UserSubscription | undefined> {
    return Array.from(this.subscriptions.values()).find((item) => item.telegramChatId === telegramChatId);
  }

  async linkTelegram(input: LinkTelegramInput): Promise<UserSubscription> {
    const existingByChat = await this.getSubscriptionByTelegramChatId(input.telegramChatId);
    if (existingByChat && existingByChat.userId !== input.userId) {
      this.subscriptions.set(existingByChat.userId, {
        ...existingByChat,
        telegramChatId: null,
        telegramUsername: null,
        updatedAt: new Date(),
      });
    }

    const existing = this.subscriptions.get(input.userId);
    const now = new Date();
    const next: UserSubscription = {
      userId: input.userId,
      email: input.email,
      telegramChatId: input.telegramChatId,
      telegramUsername: input.telegramUsername ?? existing?.telegramUsername ?? null,
      status: existing?.status ?? "expired",
      planCode: existing?.planCode ?? input.planCode,
      expiresAt: existing?.expiresAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.subscriptions.set(input.userId, next);
    return next;
  }

  async createPayment(input: CreatePaymentInput): Promise<SubscriptionPayment> {
    const payment: SubscriptionPayment = {
      id: randomUUID(),
      userId: input.userId,
      email: input.email,
      telegramChatId: input.telegramChatId,
      telegramUsername: input.telegramUsername ?? null,
      provider: input.provider,
      planCode: input.planCode,
      amountRub: input.amountRub,
      status: "pending",
      receiptNote: null,
      receiptFileId: null,
      createdAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
    };
    this.payments.set(payment.id, payment);
    return payment;
  }

  async getPayment(paymentId: string): Promise<SubscriptionPayment | undefined> {
    return this.payments.get(paymentId);
  }

  async getOpenPaymentForChat(telegramChatId: string): Promise<SubscriptionPayment | undefined> {
    return Array.from(this.payments.values())
      .filter((payment) => payment.telegramChatId === telegramChatId && (payment.status === "pending" || payment.status === "submitted"))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  }

  async submitPayment(input: SubmitPaymentInput): Promise<SubscriptionPayment> {
    const payment = this.payments.get(input.paymentId);
    if (!payment) {
      throw new Error("Платёж не найден");
    }
    if (payment.telegramChatId !== input.telegramChatId) {
      throw new Error("Этот платёж принадлежит другому пользователю");
    }
    if (payment.status === "approved" || payment.status === "rejected") {
      return payment;
    }

    const updated: SubscriptionPayment = {
      ...payment,
      status: "submitted",
      receiptNote: input.receiptNote?.trim() || payment.receiptNote,
      receiptFileId: input.receiptFileId || payment.receiptFileId,
    };
    this.payments.set(updated.id, updated);
    return updated;
  }

  async approvePayment(
    paymentId: string,
    reviewerChatId: string,
    durationDays: number,
    now = new Date(),
  ): Promise<ApprovePaymentStorageResult> {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      throw new Error("Платёж не найден");
    }

    const existingSubscription = this.subscriptions.get(payment.userId) ?? {
      userId: payment.userId,
      email: payment.email,
      telegramChatId: payment.telegramChatId,
      telegramUsername: payment.telegramUsername,
      status: "expired" as const,
      planCode: payment.planCode,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };

    if (payment.status === "approved") {
      return { payment, subscription: existingSubscription, alreadyProcessed: true };
    }
    if (payment.status === "rejected") {
      throw new Error("Отклонённый платёж нельзя одобрить");
    }

    const expiresAt = computeStackedExpiry(existingSubscription.expiresAt, now, durationDays);
    const subscription: UserSubscription = {
      ...existingSubscription,
      email: payment.email ?? existingSubscription.email,
      telegramChatId: payment.telegramChatId ?? existingSubscription.telegramChatId,
      telegramUsername: payment.telegramUsername ?? existingSubscription.telegramUsername,
      status: "active",
      planCode: payment.planCode,
      expiresAt,
      updatedAt: now,
    };
    const approved: SubscriptionPayment = {
      ...payment,
      status: "approved",
      reviewedAt: now,
      reviewedBy: reviewerChatId,
    };
    this.payments.set(approved.id, approved);
    this.subscriptions.set(subscription.userId, subscription);
    return { payment: approved, subscription, alreadyProcessed: false };
  }

  async rejectPayment(
    paymentId: string,
    reviewerChatId: string,
    now = new Date(),
  ): Promise<RejectPaymentStorageResult> {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      throw new Error("Платёж не найден");
    }
    if (payment.status === "rejected") {
      return { payment, alreadyProcessed: true };
    }
    if (payment.status === "approved") {
      throw new Error("Одобренный платёж нельзя отклонить");
    }

    const rejected: SubscriptionPayment = {
      ...payment,
      status: "rejected",
      reviewedAt: now,
      reviewedBy: reviewerChatId,
    };
    this.payments.set(rejected.id, rejected);
    return { payment: rejected, alreadyProcessed: false };
  }
}

function createDbConfig() {
  if (!process.env.DATABASE_URL) {
    return null;
  }

  return {
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  };
}

async function withClient<T>(callback: (client: InstanceType<typeof Client>) => Promise<T>): Promise<T> {
  const dbConfig = createDbConfig();
  if (!dbConfig) {
    throw new Error("DATABASE_URL environment variable is not defined.");
  }

  const client = new Client(dbConfig);
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export class PostgresSubscriptionStore implements SubscriptionStore {
  async ensureSchema(): Promise<void> {
    await withClient(async (client) => {
      await ensureSubscriptionSchema(client);
    });
  }

  async getSubscriptionByUserId(userId: string): Promise<UserSubscription | undefined> {
    return withClient(async (client) => {
      const result = await client.query("select * from user_subscriptions where user_id = $1 limit 1", [userId]);
      return result.rows[0] ? mapSubscription(result.rows[0]) : undefined;
    });
  }

  async getSubscriptionByTelegramChatId(telegramChatId: string): Promise<UserSubscription | undefined> {
    return withClient(async (client) => {
      const result = await client.query(
        "select * from user_subscriptions where telegram_chat_id = $1 limit 1",
        [telegramChatId],
      );
      return result.rows[0] ? mapSubscription(result.rows[0]) : undefined;
    });
  }

  async linkTelegram(input: LinkTelegramInput): Promise<UserSubscription> {
    return withClient(async (client) => {
      await client.query("BEGIN");
      try {
        await client.query(
          `update user_subscriptions
           set telegram_chat_id = null,
               telegram_username = null,
               updated_at = now()
           where telegram_chat_id = $1
             and user_id <> $2`,
          [input.telegramChatId, input.userId],
        );

        const result = await client.query(
          `insert into user_subscriptions (
             user_id, email, telegram_chat_id, telegram_username, status, plan_code, expires_at, created_at, updated_at
           ) values ($1, $2, $3, $4, 'expired', $5, null, now(), now())
           on conflict (user_id) do update set
             email = excluded.email,
             telegram_chat_id = excluded.telegram_chat_id,
             telegram_username = excluded.telegram_username,
             updated_at = now()
           returning *`,
          [input.userId, input.email, input.telegramChatId, input.telegramUsername ?? null, input.planCode],
        );
        await client.query("COMMIT");
        return mapSubscription(result.rows[0]);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  }

  async createPayment(input: CreatePaymentInput): Promise<SubscriptionPayment> {
    return withClient(async (client) => {
      const result = await client.query(
        `insert into subscription_payments (
           id, user_id, email, telegram_chat_id, telegram_username, provider, plan_code, amount_rub, status, created_at
         ) values ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', now())
         returning *`,
        [
          randomUUID(),
          input.userId,
          input.email,
          input.telegramChatId,
          input.telegramUsername ?? null,
          input.provider,
          input.planCode,
          input.amountRub,
        ],
      );
      return mapPayment(result.rows[0]);
    });
  }

  async getPayment(paymentId: string): Promise<SubscriptionPayment | undefined> {
    return withClient(async (client) => {
      const result = await client.query("select * from subscription_payments where id = $1 limit 1", [paymentId]);
      return result.rows[0] ? mapPayment(result.rows[0]) : undefined;
    });
  }

  async getOpenPaymentForChat(telegramChatId: string): Promise<SubscriptionPayment | undefined> {
    return withClient(async (client) => {
      const result = await client.query(
        `select * from subscription_payments
         where telegram_chat_id = $1
           and status in ('pending', 'submitted')
         order by created_at desc
         limit 1`,
        [telegramChatId],
      );
      return result.rows[0] ? mapPayment(result.rows[0]) : undefined;
    });
  }

  async submitPayment(input: SubmitPaymentInput): Promise<SubscriptionPayment> {
    return withClient(async (client) => {
      const current = await client.query("select * from subscription_payments where id = $1 limit 1", [input.paymentId]);
      if (!current.rows[0]) {
        throw new Error("Платёж не найден");
      }

      const payment = mapPayment(current.rows[0]);
      if (payment.telegramChatId !== input.telegramChatId) {
        throw new Error("Этот платёж принадлежит другому пользователю");
      }
      if (payment.status === "approved" || payment.status === "rejected") {
        return payment;
      }

      const result = await client.query(
        `update subscription_payments
         set status = 'submitted',
             receipt_note = coalesce($2, receipt_note),
             receipt_file_id = coalesce($3, receipt_file_id)
         where id = $1
         returning *`,
        [input.paymentId, input.receiptNote?.trim() || null, input.receiptFileId || null],
      );
      return mapPayment(result.rows[0]);
    });
  }

  async approvePayment(
    paymentId: string,
    reviewerChatId: string,
    durationDays: number,
    now = new Date(),
  ): Promise<ApprovePaymentStorageResult> {
    return withClient(async (client) => {
      await client.query("BEGIN");
      try {
        const paymentResult = await client.query(
          "select * from subscription_payments where id = $1 for update",
          [paymentId],
        );
        if (!paymentResult.rows[0]) {
          throw new Error("Платёж не найден");
        }

        const payment = mapPayment(paymentResult.rows[0]);
        const subscriptionResult = await client.query(
          "select * from user_subscriptions where user_id = $1 for update",
          [payment.userId],
        );
        const existing = subscriptionResult.rows[0] ? mapSubscription(subscriptionResult.rows[0]) : undefined;

        if (payment.status === "approved") {
          await client.query("COMMIT");
          return {
            payment,
            subscription: existing ?? {
              userId: payment.userId,
              email: payment.email,
              telegramChatId: payment.telegramChatId,
              telegramUsername: payment.telegramUsername,
              status: "expired",
              planCode: payment.planCode,
              expiresAt: null,
              createdAt: now,
              updatedAt: now,
            },
            alreadyProcessed: true,
          };
        }

        if (payment.status === "rejected") {
          throw new Error("Отклонённый платёж нельзя одобрить");
        }

        const expiresAt = computeStackedExpiry(existing?.expiresAt, now, durationDays);
        const updatedPayment = await client.query(
          `update subscription_payments
           set status = 'approved',
               reviewed_at = $2,
               reviewed_by = $3
           where id = $1
             and status in ('pending', 'submitted')
           returning *`,
          [paymentId, now, reviewerChatId],
        );

        if (!updatedPayment.rows[0]) {
          const latest = await client.query("select * from subscription_payments where id = $1", [paymentId]);
          const latestPayment = mapPayment(latest.rows[0]);
          const latestSubscription = await client.query(
            "select * from user_subscriptions where user_id = $1",
            [payment.userId],
          );
          await client.query("COMMIT");
          return {
            payment: latestPayment,
            subscription: latestSubscription.rows[0]
              ? mapSubscription(latestSubscription.rows[0])
              : {
                  userId: payment.userId,
                  email: payment.email,
                  telegramChatId: payment.telegramChatId,
                  telegramUsername: payment.telegramUsername,
                  status: "expired",
                  planCode: payment.planCode,
                  expiresAt: null,
                  createdAt: now,
                  updatedAt: now,
                },
            alreadyProcessed: true,
          };
        }

        const upserted = await client.query(
          `insert into user_subscriptions (
             user_id, email, telegram_chat_id, telegram_username, status, plan_code, expires_at, created_at, updated_at
           ) values ($1, $2, $3, $4, 'active', $5, $6, now(), $7)
           on conflict (user_id) do update set
             email = coalesce(excluded.email, user_subscriptions.email),
             telegram_chat_id = coalesce(excluded.telegram_chat_id, user_subscriptions.telegram_chat_id),
             telegram_username = coalesce(excluded.telegram_username, user_subscriptions.telegram_username),
             status = 'active',
             plan_code = excluded.plan_code,
             expires_at = excluded.expires_at,
             updated_at = excluded.updated_at
           returning *`,
          [
            payment.userId,
            payment.email,
            payment.telegramChatId,
            payment.telegramUsername,
            payment.planCode,
            expiresAt,
            now,
          ],
        );

        await client.query("COMMIT");
        return {
          payment: mapPayment(updatedPayment.rows[0]),
          subscription: mapSubscription(upserted.rows[0]),
          alreadyProcessed: false,
        };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  }

  async rejectPayment(
    paymentId: string,
    reviewerChatId: string,
    now = new Date(),
  ): Promise<RejectPaymentStorageResult> {
    return withClient(async (client) => {
      await client.query("BEGIN");
      try {
        const current = await client.query(
          "select * from subscription_payments where id = $1 for update",
          [paymentId],
        );
        if (!current.rows[0]) {
          throw new Error("Платёж не найден");
        }

        const payment = mapPayment(current.rows[0]);
        if (payment.status === "rejected") {
          await client.query("COMMIT");
          return { payment, alreadyProcessed: true };
        }
        if (payment.status === "approved") {
          throw new Error("Одобренный платёж нельзя отклонить");
        }

        const result = await client.query(
          `update subscription_payments
           set status = 'rejected',
               reviewed_at = $2,
               reviewed_by = $3
           where id = $1
             and status in ('pending', 'submitted')
           returning *`,
          [paymentId, now, reviewerChatId],
        );
        await client.query("COMMIT");
        return {
          payment: result.rows[0] ? mapPayment(result.rows[0]) : payment,
          alreadyProcessed: !result.rows[0],
        };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  }
}

export function createSubscriptionStore(): SubscriptionStore {
  if (!process.env.DATABASE_URL) {
    return new MemorySubscriptionStore();
  }
  return new PostgresSubscriptionStore();
}
