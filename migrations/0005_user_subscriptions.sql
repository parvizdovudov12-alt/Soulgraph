-- Additive migration: Soulgraph SBP subscription bot tables.
--
-- Safe for existing databases. This file only creates new tables and indexes.
-- It does not change users, the existing Telegram Stars `subscriptions` table,
-- or any other rows. The application also creates the same tables on startup
-- with CREATE TABLE IF NOT EXISTS, so applying this file twice is harmless.

CREATE TABLE IF NOT EXISTS "user_subscriptions" (
  "user_id" varchar PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "email" text,
  "telegram_chat_id" text,
  "telegram_username" text,
  "status" text NOT NULL DEFAULT 'expired',
  "plan_code" text NOT NULL DEFAULT 'monthly',
  "expires_at" timestamp,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_user_subscriptions_telegram_chat_id"
ON "user_subscriptions" ("telegram_chat_id")
WHERE "telegram_chat_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_user_subscriptions_status_expires_at"
ON "user_subscriptions" ("status", "expires_at");

CREATE TABLE IF NOT EXISTS "subscription_payments" (
  "id" varchar PRIMARY KEY,
  "user_id" varchar NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "email" text,
  "telegram_chat_id" text,
  "telegram_username" text,
  "provider" text NOT NULL DEFAULT 'sbp_manual',
  "plan_code" text NOT NULL DEFAULT 'monthly',
  "amount_rub" integer NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "receipt_note" text,
  "receipt_file_id" text,
  "created_at" timestamp DEFAULT now(),
  "reviewed_at" timestamp,
  "reviewed_by" text
);

CREATE INDEX IF NOT EXISTS "idx_subscription_payments_user_id"
ON "subscription_payments" ("user_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_subscription_payments_status"
ON "subscription_payments" ("status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_subscription_payments_telegram_chat_id"
ON "subscription_payments" ("telegram_chat_id", "status");
