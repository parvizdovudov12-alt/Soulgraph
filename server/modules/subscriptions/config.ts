import type { SubscriptionConfig } from "./types";

const DEFAULT_PRICE_MONTH_RUB = 490;
const DEFAULT_DURATION_DAYS = 30;
const DEFAULT_PLAN_CODE = "monthly";

function readTrimmed(env: NodeJS.ProcessEnv, key: string): string {
  return env[key]?.trim() || "";
}

function readPositiveInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key]?.trim();
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadSubscriptionConfig(env: NodeJS.ProcessEnv = process.env): SubscriptionConfig {
  const botModeRaw = readTrimmed(env, "SUBSCRIPTION_BOT_MODE").toLowerCase();
  const botMode = botModeRaw === "polling" ? "polling" : "webhook";

  return {
    botToken: readTrimmed(env, "SUBSCRIPTION_BOT_TOKEN"),
    adminChatId: readTrimmed(env, "SUBSCRIPTION_ADMIN_CHAT_ID"),
    sbpDetails: env.SUBSCRIPTION_SBP_DETAILS?.trim() || "",
    priceMonthRub: readPositiveInt(env, "SUBSCRIPTION_PRICE_MONTH_RUB", DEFAULT_PRICE_MONTH_RUB),
    durationDays: readPositiveInt(env, "SUBSCRIPTION_DURATION_DAYS", DEFAULT_DURATION_DAYS),
    botUsername: readTrimmed(env, "SUBSCRIPTION_BOT_USERNAME").replace(/^@/, ""),
    botMode,
    webhookSecret: readTrimmed(env, "SUBSCRIPTION_WEBHOOK_SECRET"),
    publicAppUrl: readTrimmed(env, "PUBLIC_APP_URL").replace(/\/$/, ""),
    planCode: readTrimmed(env, "SUBSCRIPTION_PLAN_CODE") || DEFAULT_PLAN_CODE,
    linkSecret: readTrimmed(env, "SESSION_SECRET") || readTrimmed(env, "SUBSCRIPTION_BOT_TOKEN") || "soulgraph-subscription-link",
  };
}

export function isSubscriptionBotEnabled(config: SubscriptionConfig): boolean {
  return config.botToken.length > 0;
}

export function buildBotUrl(config: SubscriptionConfig, startPayload?: string | null): string | null {
  if (!config.botUsername) {
    return null;
  }

  const base = `https://t.me/${config.botUsername}`;
  if (!startPayload) {
    return base;
  }

  return `${base}?start=${encodeURIComponent(startPayload)}`;
}
