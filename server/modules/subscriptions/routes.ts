import type { Express, Request, Response } from "express";
import { buildBotUrl, isSubscriptionBotEnabled } from "./config";
import { createStartPayload } from "./link";
import { isSubscriptionActive, type SubscriptionStore } from "./storage";
import type { SubscriptionBot } from "./bot";
import type { SubscriptionConfig, SubscriptionUserLookup, TelegramUpdate } from "./types";

export interface SubscriptionRouteDeps {
  config: SubscriptionConfig;
  store: SubscriptionStore;
  users: SubscriptionUserLookup;
  bot: SubscriptionBot | null;
}

function unauthorized(res: Response) {
  return res.status(401).json({ message: "Not authenticated" });
}

export function registerSubscriptionRoutes(app: Express, deps: SubscriptionRouteDeps) {
  app.get("/api/subscriptions/me", async (req: Request, res: Response) => {
    try {
      if (!req.session.userId) {
        return unauthorized(res);
      }

      const user = await deps.users.getUser(req.session.userId);
      if (!user) {
        return unauthorized(res);
      }

      const subscription = await deps.store.getSubscriptionByUserId(user.id);
      const active = isSubscriptionActive(subscription);
      const startPayload = createStartPayload(user.id, deps.config.linkSecret);

      res.json({
        active,
        expiresAt: active && subscription?.expiresAt ? subscription.expiresAt.toISOString() : null,
        planCode: subscription?.planCode ?? deps.config.planCode,
        botUrl: buildBotUrl(deps.config, startPayload),
      });
    } catch (error) {
      console.error("Subscription status error:", error);
      res.status(500).json({ message: "Failed to get subscription" });
    }
  });

  app.post("/api/subscriptions/telegram/webhook", async (req: Request, res: Response) => {
    try {
      if (!isSubscriptionBotEnabled(deps.config) || !deps.bot) {
        return res.status(503).json({ message: "Subscription bot is disabled" });
      }

      const webhookSecret = deps.config.webhookSecret;
      if (!webhookSecret && process.env.NODE_ENV === "production") {
        console.error("Subscription webhook rejected: SUBSCRIPTION_WEBHOOK_SECRET is not configured");
        return res.status(503).json({ message: "Subscription webhook is not configured" });
      }

      if (webhookSecret && req.get("x-telegram-bot-api-secret-token") !== webhookSecret) {
        return res.status(403).json({ message: "Invalid webhook secret" });
      }

      await deps.bot.handleUpdate(req.body as TelegramUpdate);
      res.json({ ok: true });
    } catch (error) {
      console.error("Subscription webhook error:", error);
      res.status(500).json({ message: "Failed to process subscription webhook" });
    }
  });
}
