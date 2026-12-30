import type { TelegramApi, TelegramUpdate } from "./types";

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

export class HttpTelegramApi implements TelegramApi {
  constructor(private readonly botToken: string) {}

  private endpoint(method: string) {
    return `https://api.telegram.org/bot${this.botToken}/${method}`;
  }

  private async call<T>(method: string, body?: Record<string, unknown>): Promise<T | null> {
    const response = await fetch(this.endpoint(method), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const data = await response.json() as TelegramApiResponse<T>;
    if (!response.ok || !data.ok) {
      console.error(`Telegram ${method} failed:`, data.description || response.statusText);
      return null;
    }
    return data.result ?? null;
  }

  async sendMessage(input: { chatId: string; text: string; replyMarkup?: unknown }) {
    const result = await this.call<{ message_id: number }>("sendMessage", {
      chat_id: input.chatId,
      text: input.text,
      reply_markup: input.replyMarkup,
    });
    return result ? { messageId: result.message_id } : null;
  }

  async sendPhoto(input: { chatId: string; fileId: string; caption?: string; replyMarkup?: unknown }) {
    const result = await this.call<{ message_id: number }>("sendPhoto", {
      chat_id: input.chatId,
      photo: input.fileId,
      caption: input.caption,
      reply_markup: input.replyMarkup,
    });
    return result ? { messageId: result.message_id } : null;
  }

  async editMessageText(input: { chatId: string; messageId: number; text: string; replyMarkup?: unknown }) {
    await this.call("editMessageText", {
      chat_id: input.chatId,
      message_id: input.messageId,
      text: input.text,
      reply_markup: input.replyMarkup ?? { inline_keyboard: [] },
    });
  }

  async answerCallbackQuery(input: { callbackQueryId: string; text?: string; showAlert?: boolean }) {
    await this.call("answerCallbackQuery", {
      callback_query_id: input.callbackQueryId,
      text: input.text,
      show_alert: input.showAlert ?? false,
    });
  }

  async getUpdates(offset: number, timeoutSeconds: number) {
    const result = await this.call<TelegramUpdate[]>("getUpdates", {
      offset,
      timeout: timeoutSeconds,
      allowed_updates: ["message", "callback_query"],
    });
    return result ?? [];
  }

  async setWebhook(url: string, secret?: string) {
    await this.call("setWebhook", {
      url,
      secret_token: secret || undefined,
      allowed_updates: ["message", "callback_query"],
    });
  }

  async deleteWebhook() {
    await this.call("deleteWebhook", { drop_pending_updates: false });
  }
}

export class NoopTelegramApi implements TelegramApi {
  async sendMessage() {
    return null;
  }
  async sendPhoto() {
    return null;
  }
  async editMessageText() {
    return;
  }
  async answerCallbackQuery() {
    return;
  }
  async getUpdates() {
    return [];
  }
  async setWebhook() {
    return;
  }
  async deleteWebhook() {
    return;
  }
}
