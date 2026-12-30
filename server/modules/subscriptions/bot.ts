import { isSubscriptionActive, type SubscriptionStore } from "./storage";
import type { PaymentProvider } from "./provider";
import {
  formatRuDate,
  isAdminChat,
  isEmailLike,
  parseStartPayload,
} from "./link";
import type {
  SubscriptionConfig,
  SubscriptionPayment,
  SubscriptionUserLookup,
  TelegramApi,
  TelegramCallbackQuery,
  TelegramMessage,
  TelegramUpdate,
  UserSubscription,
} from "./types";

const MAIN_KEYBOARD = {
  inline_keyboard: [
    [{ text: "💳 Оформить / продлить подписку", callback_data: "pay" }],
    [{ text: "📊 Мой статус", callback_data: "status" }],
  ],
};

function paidKeyboard(paymentId: string) {
  return {
    inline_keyboard: [[{ text: "✅ Я оплатил", callback_data: `paid:${paymentId}` }]],
  };
}

function adminKeyboard(paymentId: string) {
  return {
    inline_keyboard: [[
      { text: "✅ Одобрить", callback_data: `ok:${paymentId}` },
      { text: "❌ Отклонить", callback_data: `no:${paymentId}` },
    ]],
  };
}

function chatIdOf(message: TelegramMessage | undefined, fallback?: number): string {
  return String(message?.chat.id ?? fallback ?? "");
}

function usernameOf(from?: { username?: string } | null): string | null {
  return from?.username ? from.username : null;
}

export interface SubscriptionBotDeps {
  config: SubscriptionConfig;
  store: SubscriptionStore;
  provider: PaymentProvider;
  users: SubscriptionUserLookup;
  telegram: TelegramApi;
  now?: () => Date;
}

export class SubscriptionBot {
  private readonly awaitingEmail = new Set<string>();
  private polling = false;
  private pollOffset = 0;

  constructor(private readonly deps: SubscriptionBotDeps) {}

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await this.handleCallback(update.callback_query);
      return;
    }

    if (update.message) {
      await this.handleMessage(update.message);
    }
  }

  async startPolling(): Promise<void> {
    if (this.polling) {
      return;
    }

    this.polling = true;
    await this.deps.telegram.deleteWebhook();

    while (this.polling) {
      try {
        const updates = await this.deps.telegram.getUpdates(this.pollOffset, 25);
        for (const update of updates) {
          this.pollOffset = update.update_id + 1;
          await this.handleUpdate(update);
        }
      } catch (error) {
        console.error("Subscription bot polling error:", error);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  stopPolling() {
    this.polling = false;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private async handleMessage(message: TelegramMessage) {
    const chatId = chatIdOf(message);
    const text = message.text?.trim() || "";
    const photoId = message.photo?.length ? message.photo[message.photo.length - 1]?.file_id : null;

    if (text.startsWith("/start")) {
      const payload = text.slice("/start".length).trim();
      await this.handleStart(chatId, message, payload);
      return;
    }

    if (text === "/status" || text === "📊 Мой статус") {
      await this.sendStatus(chatId);
      return;
    }

    if (this.awaitingEmail.has(chatId) && isEmailLike(text)) {
      await this.linkByEmail(chatId, message, text);
      return;
    }

    const openPayment = await this.deps.store.getOpenPaymentForChat(chatId);
    if (openPayment && (photoId || (text && !text.startsWith("/")))) {
      await this.submitPaid(chatId, openPayment.id, {
        receiptNote: text && !text.startsWith("/") ? text : message.caption ?? null,
        receiptFileId: photoId,
      });
      return;
    }

    if (this.awaitingEmail.has(chatId)) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Пришлите email аккаунта Soulgraph, например name@example.com.",
      });
      return;
    }

    await this.sendStatus(chatId);
  }

  private async handleStart(chatId: string, message: TelegramMessage, payload: string) {
    if (payload) {
      const parsed = parseStartPayload(payload, this.deps.config.linkSecret);
      if (parsed?.userId) {
        const user = await this.deps.users.getUser(parsed.userId);
        if (user) {
          await this.completeLink(chatId, message, user.id, user.email);
          return;
        }
      }
      if (parsed?.email) {
        await this.linkByEmail(chatId, message, parsed.email);
        return;
      }
    }

    const existing = await this.deps.store.getSubscriptionByTelegramChatId(chatId);
    if (existing) {
      this.awaitingEmail.delete(chatId);
      await this.sendStatus(chatId, existing);
      return;
    }

    this.awaitingEmail.add(chatId);
    await this.deps.telegram.sendMessage({
      chatId,
      text: [
        "Здравствуйте! Это бот подписки Soulgraph.",
        "",
        "Пришлите email вашего аккаунта Soulgraph, чтобы привязать Telegram.",
      ].join("\n"),
    });
  }

  private async linkByEmail(chatId: string, message: TelegramMessage, email: string) {
    const user = await this.deps.users.findUserByEmail(email);
    if (!user) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Аккаунт с таким email не найден. Проверьте адрес и пришлите его ещё раз.",
      });
      return;
    }

    await this.completeLink(chatId, message, user.id, user.email);
  }

  private async completeLink(
    chatId: string,
    message: TelegramMessage,
    userId: string,
    email: string | null,
  ) {
    const linked = await this.deps.store.getSubscriptionByTelegramChatId(chatId);
    if (linked && linked.userId !== userId) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Этот Telegram уже привязан к другому аккаунту Soulgraph. Если это ошибка, напишите администратору.",
      });
      return;
    }

    const current = await this.deps.store.getSubscriptionByUserId(userId);
    if (current?.telegramChatId && current.telegramChatId !== chatId) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Этот аккаунт Soulgraph уже привязан к другому Telegram. Если это ошибка, напишите администратору.",
      });
      return;
    }

    await this.deps.store.linkTelegram({
      userId,
      email,
      telegramChatId: chatId,
      telegramUsername: usernameOf(message.from),
      planCode: this.deps.config.planCode,
    });

    if (this.deps.users.updateUserTelegramId) {
      const user = await this.deps.users.getUser(userId);
      if (user && !user.telegramId) {
        await this.deps.users.updateUserTelegramId(userId, chatId);
      }
    }

    this.awaitingEmail.delete(chatId);
    await this.sendStatus(chatId);
  }

  private async sendStatus(chatId: string, known?: UserSubscription) {
    const subscription = known ?? await this.deps.store.getSubscriptionByTelegramChatId(chatId);
    if (!subscription) {
      this.awaitingEmail.add(chatId);
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Сначала привяжите аккаунт: пришлите email Soulgraph или откройте бота из личного кабинета.",
      });
      return;
    }

    const active = isSubscriptionActive(subscription, this.now());
    const statusLine = active && subscription.expiresAt
      ? `Активна до ${formatRuDate(subscription.expiresAt)}`
      : "Не активна";

    await this.deps.telegram.sendMessage({
      chatId,
      text: [
        "📊 Статус подписки Soulgraph",
        subscription.email ? `Аккаунт: ${subscription.email}` : null,
        `Статус: ${statusLine}`,
      ].filter(Boolean).join("\n"),
      replyMarkup: MAIN_KEYBOARD,
    });
  }

  private async handleCallback(query: TelegramCallbackQuery) {
    const data = query.data || "";
    const chatId = chatIdOf(query.message, query.from.id);
    const fromId = String(query.from.id);

    if (data === "status") {
      await this.deps.telegram.answerCallbackQuery({ callbackQueryId: query.id });
      await this.sendStatus(chatId);
      return;
    }

    if (data === "pay") {
      await this.deps.telegram.answerCallbackQuery({ callbackQueryId: query.id });
      await this.startPayment(chatId, query);
      return;
    }

    if (data.startsWith("paid:")) {
      await this.deps.telegram.answerCallbackQuery({ callbackQueryId: query.id, text: "Заявка отправлена" });
      await this.submitPaid(chatId, data.slice("paid:".length), {});
      return;
    }

    if (data.startsWith("ok:") || data.startsWith("no:")) {
      await this.reviewPayment(query, data.startsWith("ok:") ? "approve" : "reject", data.slice(3), chatId, fromId);
      return;
    }

    await this.deps.telegram.answerCallbackQuery({ callbackQueryId: query.id });
  }

  private async startPayment(chatId: string, query: TelegramCallbackQuery) {
    const subscription = await this.deps.store.getSubscriptionByTelegramChatId(chatId);
    if (!subscription) {
      this.awaitingEmail.add(chatId);
      await this.deps.telegram.sendMessage({
        chatId,
        text: "Сначала привяжите аккаунт Soulgraph: пришлите email.",
      });
      return;
    }

    const payment = await this.deps.provider.createPaymentRequest({
      userId: subscription.userId,
      email: subscription.email,
      telegramChatId: chatId,
      telegramUsername: usernameOf(query.from) ?? subscription.telegramUsername,
    });
    const instructions = this.deps.provider.getPaymentInstructions(payment);
    await this.deps.telegram.sendMessage({
      chatId,
      text: instructions.text,
      replyMarkup: paidKeyboard(payment.id),
    });
  }

  private async submitPaid(
    chatId: string,
    paymentId: string,
    receipt: { receiptNote?: string | null; receiptFileId?: string | null },
  ) {
    try {
      const payment = await this.deps.provider.handleUserPaid({
        paymentId,
        telegramChatId: chatId,
        receiptNote: receipt.receiptNote,
        receiptFileId: receipt.receiptFileId,
      });

      if (payment.status === "approved") {
        await this.deps.telegram.sendMessage({
          chatId,
          text: "Этот платёж уже одобрен.",
        });
        return;
      }
      if (payment.status === "rejected") {
        await this.deps.telegram.sendMessage({
          chatId,
          text: "Этот платёж уже отклонён. Можно оформить новую заявку.",
          replyMarkup: MAIN_KEYBOARD,
        });
        return;
      }

      await this.deps.telegram.sendMessage({
        chatId,
        text: "Спасибо! Заявка отправлена администратору. Мы сообщим, когда подписка будет активирована.",
      });
      await this.notifyAdmin(payment);
    } catch (error) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: error instanceof Error ? error.message : "Не удалось отправить заявку.",
      });
    }
  }

  private async notifyAdmin(payment: SubscriptionPayment) {
    const adminChatId = this.deps.config.adminChatId;
    if (!adminChatId) {
      console.error("SUBSCRIPTION_ADMIN_CHAT_ID is not set; payment is waiting without an admin card", payment.id);
      return;
    }

    const caption = [
      "Новая заявка на подписку",
      `Платёж: ${payment.id}`,
      `Email: ${payment.email || "не указан"}`,
      `Telegram: ${payment.telegramUsername ? `@${payment.telegramUsername}` : "без username"} / ${payment.telegramChatId}`,
      `Сумма: ${payment.amountRub} ₽`,
      `Срок: ${this.deps.config.durationDays} дн.`,
      payment.receiptNote ? `Комментарий: ${payment.receiptNote}` : null,
    ].filter(Boolean).join("\n");

    if (payment.receiptFileId) {
      await this.deps.telegram.sendPhoto({
        chatId: adminChatId,
        fileId: payment.receiptFileId,
        caption,
        replyMarkup: adminKeyboard(payment.id),
      });
      return;
    }

    await this.deps.telegram.sendMessage({
      chatId: adminChatId,
      text: caption,
      replyMarkup: adminKeyboard(payment.id),
    });
  }

  private async reviewPayment(
    query: TelegramCallbackQuery,
    action: "approve" | "reject",
    paymentId: string,
    chatId: string,
    fromId: string,
  ) {
    if (!isAdminChat(this.deps.config.adminChatId, chatId, fromId)) {
      await this.deps.telegram.answerCallbackQuery({
        callbackQueryId: query.id,
        text: "Недостаточно прав",
        showAlert: true,
      });
      return;
    }

    await this.deps.telegram.answerCallbackQuery({ callbackQueryId: query.id });

    try {
      if (action === "approve") {
        const result = await this.deps.provider.approvePayment({
          paymentId,
          reviewerChatId: fromId,
        });
        const until = result.subscription.expiresAt ? formatRuDate(result.subscription.expiresAt) : "";
        const adminText = result.alreadyProcessed
          ? `✅ Одобрено (активна до ${until})`
          : `✅ Одобрено (активна до ${until})`;

        if (query.message) {
          await this.deps.telegram.editMessageText({
            chatId,
            messageId: query.message.message_id,
            text: adminText,
          });
        }

        if (!result.alreadyProcessed && result.payment.telegramChatId) {
          await this.deps.telegram.sendMessage({
            chatId: result.payment.telegramChatId,
            text: `Подписка активирована. Активна до ${until}.`,
            replyMarkup: MAIN_KEYBOARD,
          });
        }
        return;
      }

      const result = await this.deps.provider.rejectPayment({
        paymentId,
        reviewerChatId: fromId,
      });

      if (query.message) {
        await this.deps.telegram.editMessageText({
          chatId,
          messageId: query.message.message_id,
          text: "❌ Отклонено",
        });
      }

      if (!result.alreadyProcessed && result.payment.telegramChatId) {
        await this.deps.telegram.sendMessage({
          chatId: result.payment.telegramChatId,
          text: "К сожалению, оплату не удалось подтвердить. Если вы уже перевели деньги, напишите администратору или оформите заявку ещё раз.",
          replyMarkup: MAIN_KEYBOARD,
        });
      }
    } catch (error) {
      await this.deps.telegram.sendMessage({
        chatId,
        text: error instanceof Error ? error.message : "Не удалось обработать заявку.",
      });
    }
  }
}

export function createSubscriptionBot(deps: SubscriptionBotDeps) {
  return new SubscriptionBot(deps);
}
