# Subscription payment bot

Isolated Soulgraph module for a monthly subscription paid by **manual SBP transfer** and approved in Telegram.

Existing Telegram Stars routes (`/api/me/subscription`, `/api/payments/telegram/*`) are unchanged. This module stores its own tables: `user_subscriptions` and `subscription_payments`.

## Environment

Copy values into `.env`. Never commit real tokens, chat IDs, or bank details.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `SUBSCRIPTION_BOT_TOKEN` | For the bot | empty | Telegram bot token. If empty, the module stays disabled and the main server still starts. |
| `SUBSCRIPTION_ADMIN_CHAT_ID` | For approvals | empty | Telegram chat/user ID that receives payment cards and may press Approve/Reject. |
| `SUBSCRIPTION_SBP_DETAILS` | For payers | empty | Free-text SBP instructions shown to the user (phone, bank, recipient). |
| `SUBSCRIPTION_PRICE_MONTH_RUB` | No | `490` | Price in rubles. |
| `SUBSCRIPTION_DURATION_DAYS` | No | `30` | Days added on approval. Renewal stacks from `max(now, current_expires_at)`. |
| `SUBSCRIPTION_BOT_USERNAME` | No | empty | Bot username without `@`, used to build `botUrl` for the web app. |
| `SUBSCRIPTION_BOT_MODE` | No | `webhook` | `webhook` or `polling`. Polling is ignored on Vercel. |
| `SUBSCRIPTION_WEBHOOK_SECRET` | Production webhook | empty | Compared with `X-Telegram-Bot-Api-Secret-Token`. Required in production when the bot is enabled. |
| `PUBLIC_APP_URL` | Webhook setup | empty | Used to call `setWebhook` at startup. |
| `SESSION_SECRET` | Deep links | fallback | Signs `/start` payloads from `GET /api/subscriptions/me`. |

## HTTP

- `GET /api/subscriptions/me` — authenticated. Returns `{ active, expiresAt, planCode, botUrl }`.
- `POST /api/subscriptions/telegram/webhook` — Telegram updates.

## Bot flow

1. User opens the bot and links a Soulgraph account by email or by the signed deep link from `/api/subscriptions/me`.
2. **Оформить / продлить подписку** creates a `pending` payment and shows SBP instructions.
3. **Я оплатил** (or a receipt photo/comment) marks the payment `submitted` and sends an admin card.
4. Only `SUBSCRIPTION_ADMIN_CHAT_ID` can approve or reject.
5. Approve is idempotent: a second click does not extend the subscription again.

## Switching providers

`PaymentProvider` in `provider.ts` is the swap point. `SbpManualProvider` is the default. A future ЮKassa or Telegram Stars implementation only needs a new provider file and a one-line change in `createDefaultPaymentProvider`.

## Schema

Tables are created with `CREATE TABLE IF NOT EXISTS` when the module starts. The same SQL is in `migrations/0005_user_subscriptions.sql`.
