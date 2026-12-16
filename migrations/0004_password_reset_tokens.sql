-- Additive migration: password reset tokens.
--
-- Safe for existing databases. This file only creates a new table and indexes.
-- It does not change users, events, goals, or any other existing rows.
-- The application also creates the same table on startup
-- (PostgresStorage.initialize) with CREATE TABLE IF NOT EXISTS, so applying
-- this file twice is harmless.
--
-- What is stored: a SHA-256 hash of a random single-use token, plus an expiry
-- set by the app to 45 minutes. The raw token is emailed and is never written
-- to the database. used_at is set when the token is spent. Older unused tokens
-- for the same user are marked used when a new one is issued.
--
-- Do not run reset or bootstrap scripts as part of this migration.

CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
  "id" varchar PRIMARY KEY,
  "user_id" varchar NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_user_id"
ON "password_reset_tokens" ("user_id");

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_expires_at"
ON "password_reset_tokens" ("expires_at");
