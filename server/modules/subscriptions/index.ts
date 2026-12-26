import type { Express } from "express";
import { isSubscriptionBotEnabled, loadSubscriptionConfig } from "./config";
import { createSubscriptionBot, type SubscriptionBot } from "./bot";
import { createDefaultPaymentProvider } from "./sbpProvider";
import { registerSubscriptionRoutes } from "./routes";
import { createSubscriptionStore, type SubscriptionStore } from "./storage";
import { HttpTelegramApi, NoopTelegramApi } from "./telegramApi";
import type { SubscriptionConfig, SubscriptionUserLookup, TelegramApi } from "./types";

export interface RegisterSubscriptionModuleOptions {
  config?: SubscriptionConfig;
  store?: SubscriptionStore;
  telegram?: TelegramApi;
  startBot?: boolean;
}

export interface SubscriptionModuleHandle {
  enabled: boolean;
  config: SubscriptionConfig;
  store: SubscriptionStore;
  bot: SubscriptionBot | null;
  stop: () => Promise<void>;
}

export async function startSubscriptionBot(options: {
  config: SubscriptionConfig;
  bot: SubscriptionBot | null;
  telegram: TelegramApi;
}): Promise<{ enabled: boolean; mode: "disabled" | "webhook" | "polling" }> {
  if (!isSubscriptionBotEnabled(options.config) || !options.bot) {
    return { enabled: false, mode: "disabled" };
  }

  const usePolling = options.config.botMode === "polling" && !process.env.VERCEL;
  if (usePolling) {
    void options.bot.startPolling();
    return { enabled: true, mode: "polling" };
  }

  if (options.config.publicAppUrl) {
    const webhookUrl = `${options.config.publicAppUrl}/api/subscriptions/telegram/webhook`;
    await options.telegram.setWebhook(webhookUrl, options.config.webhookSecret || undefined);
  }

  return { enabled: true, mode: "webhook" };
}

export async function registerSubscriptionModule(
  app: Express,
  users: SubscriptionUserLookup,
  options: RegisterSubscriptionModuleOptions = {},
): Promise<SubscriptionModuleHandle> {
  const config = options.config ?? loadSubscriptionConfig();
  const store = options.store ?? createSubscriptionStore();

  try {
    await store.ensureSchema();
  } catch (error) {
    console.error("Subscription schema bootstrap failed:", error);
  }

  const enabled = isSubscriptionBotEnabled(config);
  const telegram = options.telegram ?? (enabled ? new HttpTelegramApi(config.botToken) : new NoopTelegramApi());
  const provider = createDefaultPaymentProvider(store, config);
  const bot = enabled
    ? createSubscriptionBot({ config, store, provider, users, telegram })
    : null;

  registerSubscriptionRoutes(app, { config, store, users, bot });

  if (options.startBot !== false) {
    try {
      const started = await startSubscriptionBot({
        config,
        bot,
        telegram,
      });
      if (!started.enabled) {
        console.log("Subscription bot is disabled: SUBSCRIPTION_BOT_TOKEN is not set");
      } else {
        console.log(`Subscription bot started in ${started.mode} mode`);
      }
    } catch (error) {
      console.error("Subscription bot failed to start:", error);
    }
  }

  return {
    enabled,
    config,
    store,
    bot,
    stop: async () => {
      bot?.stopPolling();
    },
  };
}

export { loadSubscriptionConfig, isSubscriptionBotEnabled } from "./config";
export { MemorySubscriptionStore, PostgresSubscriptionStore, createSubscriptionStore } from "./storage";
export { SbpManualProvider, createDefaultPaymentProvider } from "./sbpProvider";
export { createSubscriptionBot } from "./bot";
export type { PaymentProvider } from "./provider";
