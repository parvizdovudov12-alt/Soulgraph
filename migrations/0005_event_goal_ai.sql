-- Additive migration: store per-action AI goal evaluation on news_events.
--
-- Safe for existing databases. Adds nullable columns only; existing rows are
-- preserved untouched (NULL means not yet evaluated by AI, so the app uses a
-- simple sign-based fallback until evaluated).
-- PostgresStorage.initialize() also executes the same ADD COLUMN IF NOT EXISTS
-- statements on startup, so running this migration twice is harmless.

ALTER TABLE "news_events"
  ADD COLUMN IF NOT EXISTS "goal_direction" text,
  ADD COLUMN IF NOT EXISTS "goal_score" integer,
  ADD COLUMN IF NOT EXISTS "goal_advice" text,
  ADD COLUMN IF NOT EXISTS "goal_evaluated_for" text;
