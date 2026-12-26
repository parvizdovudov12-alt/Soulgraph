import assert from "node:assert/strict";
import test from "node:test";
import { loadSubscriptionConfig } from "./modules/subscriptions/config.ts";
import { createSubscriptionBot } from "./modules/subscriptions/bot.ts";
import { startSubscriptionBot } from "./modules/subscriptions/index.ts";
import { SbpManualProvider } from "./modules/subscriptions/sbpProvider.ts";
import { MemorySubscriptionStore } from "./modules/subscriptions/storage.ts";
import type { SubscriptionConfig, SubscriptionUserLookup, TelegramApi, TelegramUpdate } from "./modules/subscriptions/types.ts";

class RecordingTelegramApi implements TelegramApi {
  messages: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
  photos: Array<{ chatId: string; fileId: string; caption?: string }> = [];
  edits: Array<{ chatId: string; messageId: number; text: string }> = [];
  answers: Array<{ callbackQueryId: string; text?: string; showAlert?: boolean }> = [];

  async sendMessage(input: { chatId: string; text: string; replyMarkup?: unknown }) {
    this.messages.push(input);
    return { messageId: this.messages.length };
  }

  async sendPhoto(input: { chatId: string; fileId: string; caption?: string; replyMarkup?: unknown }) {
    this.photos.push(input);
    return { messageId: this.photos.length };
  }

  async editMessageText(input: { chatId: string; messageId: number; text: string }) {
    this.edits.push(input);
  }

  async answerCallbackQuery(input: { callbackQueryId: string; text?: string; showAlert?: boolean }) {
    this.answers.push(input);
  }

  async getUpdates() {
    return [] as TelegramUpdate[];
  }

  async setWebhook() {
    return;
  }

  async deleteWebhook() {
    return;
  }
}

function testConfig(overrides: Partial<SubscriptionConfig> = {}): SubscriptionConfig {
  return {
    botToken: "test-token",
    adminChatId: "1001",
    sbpDetails: "СБП: тестовые реквизиты",
    priceMonthRub: 490,
    durationDays: 30,
    botUsername: "soulgraph_sub_bot",
    botMode: "webhook",
    webhookSecret: "secret",
    publicAppUrl: "https://app.test",
    planCode: "monthly",
    linkSecret: "test-link-secret",
    ...overrides,
  };
}

function createUsers(): SubscriptionUserLookup {
  const users = [
    { id: "11111111-1111-4111-8111-111111111111", email: "owner@example.com", telegramId: null },
  ];

  return {
    async getUser(id: string) {
      return users.find((user) => user.id === id);
    },
    async findUserByEmail(email: string) {
      return users.find((user) => user.email === email.trim().toLowerCase());
    },
  };
}

async function setup() {
  const store = new MemorySubscriptionStore();
  const config = testConfig();
  const telegram = new RecordingTelegramApi();
  const users = createUsers();
  const provider = new SbpManualProvider(store, config);
  const bot = createSubscriptionBot({
    config,
    store,
    provider,
    users,
    telegram,
  });

  await store.linkTelegram({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
    telegramUsername: "payer",
    planCode: "monthly",
  });

  return { store, config, telegram, users, provider, bot };
}

function usersUserId() {
  return "11111111-1111-4111-8111-111111111111";
}

test("creating a payment request stores a pending SBP payment with configured amount", async () => {
  const { provider, config } = await setup();
  const payment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
    telegramUsername: "payer",
  });

  assert.equal(payment.status, "pending");
  assert.equal(payment.provider, "sbp_manual");
  assert.equal(payment.amountRub, config.priceMonthRub);
  assert.equal(payment.planCode, "monthly");

  const instructions = provider.getPaymentInstructions(payment);
  assert.match(instructions.text, /490 ₽ \/ 30 дн/);
  assert.match(instructions.text, /СБП: тестовые реквизиты/);
  assert.match(instructions.text, new RegExp(payment.id));
});

test("approving a submitted payment activates the subscription and is idempotent", async () => {
  const { provider, store } = await setup();
  const payment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
  });
  await provider.handleUserPaid({ paymentId: payment.id, telegramChatId: "2002" });

  const beforeApprove = Date.now();
  const first = await provider.approvePayment({ paymentId: payment.id, reviewerChatId: "1001" });
  const afterApprove = Date.now();
  assert.equal(first.alreadyProcessed, false);
  assert.equal(first.payment.status, "approved");
  assert.equal(first.subscription.status, "active");
  assert.ok(first.subscription.expiresAt);
  const durationMs = 30 * 24 * 60 * 60 * 1000;
  assert.ok(first.subscription.expiresAt.getTime() >= beforeApprove + durationMs - 1000);
  assert.ok(first.subscription.expiresAt.getTime() <= afterApprove + durationMs + 1000);

  const second = await provider.approvePayment({ paymentId: payment.id, reviewerChatId: "1001" });
  assert.equal(second.alreadyProcessed, true);
  assert.equal(second.subscription.expiresAt?.toISOString(), first.subscription.expiresAt?.toISOString());

  const stored = await store.getSubscriptionByUserId(usersUserId());
  assert.equal(stored?.expiresAt?.toISOString(), first.subscription.expiresAt?.toISOString());
});

test("renewal stacks from the current expiry when the subscription is still active", async () => {
  const { provider } = await setup();
  const firstPayment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
  });
  const first = await provider.approvePayment({ paymentId: firstPayment.id, reviewerChatId: "1001" });
  const firstExpiry = first.subscription.expiresAt;
  assert.ok(firstExpiry);

  const secondPayment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
  });
  const second = await provider.approvePayment({ paymentId: secondPayment.id, reviewerChatId: "1001" });
  assert.equal(
    second.subscription.expiresAt?.toISOString(),
    new Date(firstExpiry.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  );
});

test("rejecting a payment marks it rejected and does not activate the subscription", async () => {
  const { provider, store } = await setup();
  const payment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
  });
  await provider.handleUserPaid({
    paymentId: payment.id,
    telegramChatId: "2002",
    receiptNote: "оплатил утром",
  });

  const rejected = await provider.rejectPayment({ paymentId: payment.id, reviewerChatId: "1001" });
  assert.equal(rejected.alreadyProcessed, false);
  assert.equal(rejected.payment.status, "rejected");

  const subscription = await store.getSubscriptionByUserId(usersUserId());
  assert.notEqual(subscription?.status, "active");
});

test("only the configured admin chat can approve or reject a payment", async () => {
  const { provider, bot, telegram, store } = await setup();
  const payment = await provider.createPaymentRequest({
    userId: usersUserId(),
    email: "owner@example.com",
    telegramChatId: "2002",
  });
  await provider.handleUserPaid({ paymentId: payment.id, telegramChatId: "2002" });

  await bot.handleUpdate({
    update_id: 1,
    callback_query: {
      id: "cb-user",
      from: { id: 2002, username: "payer" },
      data: `ok:${payment.id}`,
      message: {
        message_id: 10,
        chat: { id: 2002 },
        text: "card",
      },
    },
  });

  const stillSubmitted = await store.getPayment(payment.id);
  assert.equal(stillSubmitted?.status, "submitted");
  assert.equal(telegram.answers.at(-1)?.text, "Недостаточно прав");

  await bot.handleUpdate({
    update_id: 2,
    callback_query: {
      id: "cb-admin",
      from: { id: 1001 },
      data: `ok:${payment.id}`,
      message: {
        message_id: 11,
        chat: { id: 1001 },
        text: "card",
      },
    },
  });

  const approved = await store.getPayment(payment.id);
  assert.equal(approved?.status, "approved");
  assert.match(telegram.edits.at(-1)?.text ?? "", /Одобрено/);
});

test("subscription bot stays disabled and does not throw when the token is unset", async () => {
  const previous = process.env.SUBSCRIPTION_BOT_TOKEN;
  delete process.env.SUBSCRIPTION_BOT_TOKEN;

  try {
    const config = loadSubscriptionConfig({ ...process.env, SUBSCRIPTION_BOT_TOKEN: "" });
    assert.equal(config.botToken, "");

    const started = await startSubscriptionBot({
      config,
      bot: null,
      telegram: new RecordingTelegramApi(),
    });
    assert.deepEqual(started, { enabled: false, mode: "disabled" });
  } finally {
    if (previous === undefined) {
      delete process.env.SUBSCRIPTION_BOT_TOKEN;
    } else {
      process.env.SUBSCRIPTION_BOT_TOKEN = previous;
    }
  }
});
