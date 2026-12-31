import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type { Express, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { forgotPasswordSchema, resetPasswordSchema, type PasswordResetRecord, type User } from "@shared/schema";
import { storage as defaultStorage } from "./storage";
import { createMailer, type PasswordResetMailer } from "./mailer";

export const PASSWORD_RESET_TTL_MS = 45 * 60 * 1000;
export const PASSWORD_RESET_REQUEST_MESSAGE =
  "Если аккаунт с этим email существует, ссылка для сброса пароля отправлена на почту. Проверьте входящие и папку «Спам». Если письма нет, проверьте, что email указан без ошибки.";
export const PASSWORD_RESET_EMAIL_NOT_FOUND_MESSAGE = PASSWORD_RESET_REQUEST_MESSAGE;
export const PASSWORD_RESET_EMAIL_NOT_FOUND_CODE = "EMAIL_NOT_FOUND";
export const PASSWORD_RESET_RATE_LIMIT_MESSAGE = "Слишком много запросов. Попробуйте позже.";
export const PASSWORD_RESET_INVALID_MESSAGE = "Ссылка недействительна или устарела. Запросите сброс пароля ещё раз.";
export const PASSWORD_RESET_SUCCESS_MESSAGE = "Пароль обновлён. Войдите с новым паролем.";

const RESET_WINDOW_MS = 15 * 60 * 1000;

export interface PasswordResetStorage {
  findUserByEmail(email: string): Promise<User | undefined>;
  createPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  findPasswordResetToken(tokenHash: string): Promise<PasswordResetRecord | undefined>;
  consumePasswordReset(tokenHash: string, passwordHash: string, now: Date): Promise<"ok" | "invalid">;
}

interface LimitBucket {
  count: number;
  resetAt: number;
}

export function createCounterLimit(max: number, windowMs: number) {
  const buckets = new Map<string, LimitBucket>();

  return {
    take(key: string, now: number) {
      if (buckets.size > 5000) {
        for (const [bucketKey, bucket] of Array.from(buckets.entries())) {
          if (bucket.resetAt <= now) buckets.delete(bucketKey);
        }
      }

      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }

      if (existing.count >= max) return false;
      existing.count += 1;
      return true;
    },
  };
}

export interface PasswordResetDeps {
  storage: PasswordResetStorage;
  mailer: PasswordResetMailer;
  now: () => number;
  ttlMs: number;
  resolveAppBaseUrl: (req: Request) => string | null;
  isProduction: boolean;
  ipLimit: { take(key: string, now: number): boolean };
  emailLimit: { take(key: string, now: number): boolean };
}

export function hashPasswordResetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function resolveAppBaseUrl(req: Request): string | null {
  const configured = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    console.warn("PUBLIC_APP_URL is not set. Password reset email was not sent.");
    return null;
  }

  const host = req.get("host");
  if (!host) return null;
  const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded || req.protocol || "http";
  return `${proto}://${host}`;
}

function clientIp(req: Request) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function logDevLink(isProduction: boolean, resetUrl: string) {
  if (!isProduction) {
    console.info(`Password reset link (development only): ${resetUrl}`);
  }
}

export async function requestPasswordReset(deps: PasswordResetDeps, req: Request, res: Response) {
  const now = deps.now();
  if (!deps.ipLimit.take(clientIp(req), now)) {
    res.status(429).json({ message: PASSWORD_RESET_RATE_LIMIT_MESSAGE });
    return;
  }

  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Введите корректный email." });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (!deps.emailLimit.take(email, now)) {
    res.status(429).json({ message: PASSWORD_RESET_RATE_LIMIT_MESSAGE });
    return;
  }

  try {
    const user = await deps.storage.findUserByEmail(email);
    if (!user?.email) {
      // Same response as for a known email (no account enumeration), but leave a trace in the log.
      console.info("Password reset requested for an email without an account. No email was sent.");
      res.json({ message: PASSWORD_RESET_REQUEST_MESSAGE });
      return;
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashPasswordResetToken(token);
    await deps.storage.createPasswordResetToken(user.id, tokenHash, new Date(now + deps.ttlMs));
    const baseUrl = deps.resolveAppBaseUrl(req);
    if (!baseUrl) {
      console.warn("Password reset link was not sent because the public app URL is missing.");
    } else {
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        await deps.mailer.sendPasswordReset(user.email, resetUrl);
        if (deps.mailer.isConfigured && !deps.mailer.isConfigured()) {
          console.warn("Password reset email was not sent: SMTP is not configured.");
        } else {
          console.info("Password reset email sent.");
        }
      } catch (error) {
        console.warn("Password reset email could not be delivered. The request will still succeed.");
        logDevLink(deps.isProduction, resetUrl);
        if (process.env.NODE_ENV !== "test") {
          console.warn(error instanceof Error ? error.message : error);
        }
      }
    }
  } catch (error) {
    console.warn("Password reset request failed internally.");
    if (process.env.NODE_ENV !== "production") {
      console.warn(error instanceof Error ? error.message : error);
    }
    res.status(500).json({ message: "Не удалось отправить запрос. Попробуйте ещё раз." });
    return;
  }

  res.json({ message: PASSWORD_RESET_REQUEST_MESSAGE });
}

export async function confirmPasswordReset(deps: PasswordResetDeps, req: Request, res: Response) {
  const now = deps.now();
  if (!deps.ipLimit.take(`reset:${clientIp(req)}`, now)) {
    res.status(429).json({ message: PASSWORD_RESET_RATE_LIMIT_MESSAGE });
    return;
  }

  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    const passwordIssue = parsed.error.issues.some((issue) => issue.path[0] === "password");
    res.status(400).json({
      message: passwordIssue
        ? "Пароль должен содержать минимум 8 символов."
        : PASSWORD_RESET_INVALID_MESSAGE,
    });
    return;
  }

  const tokenHash = hashPasswordResetToken(parsed.data.token);
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const outcome = await deps.storage.consumePasswordReset(tokenHash, passwordHash, new Date(deps.now()));
  if (outcome !== "ok") {
    res.status(400).json({ message: PASSWORD_RESET_INVALID_MESSAGE });
    return;
  }

  res.json({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
}

export function registerPasswordResetRoutes(app: Express, overrides: Partial<PasswordResetDeps> = {}) {
  const deps: PasswordResetDeps = {
    storage: defaultStorage,
    mailer: createMailer(),
    now: () => Date.now(),
    ttlMs: PASSWORD_RESET_TTL_MS,
    resolveAppBaseUrl,
    isProduction: process.env.NODE_ENV === "production",
    ipLimit: createCounterLimit(8, RESET_WINDOW_MS),
    emailLimit: createCounterLimit(5, RESET_WINDOW_MS),
    ...overrides,
  };

  app.post("/api/auth/forgot-password", (req, res) => {
    void requestPasswordReset(deps, req, res);
  });

  app.post("/api/auth/reset-password", (req, res) => {
    void confirmPasswordReset(deps, req, res);
  });
}

export function tokenHashesMatch(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}
