import assert from "node:assert/strict";
import { createHash } from "crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import bcrypt from "bcryptjs";
import { MemStorage } from "./storage.ts";
import { createMailer } from "./mailer.ts";
import {
  PASSWORD_RESET_EMAIL_NOT_FOUND_CODE,
  PASSWORD_RESET_EMAIL_NOT_FOUND_MESSAGE,
  PASSWORD_RESET_INVALID_MESSAGE,
  PASSWORD_RESET_RATE_LIMIT_MESSAGE,
  PASSWORD_RESET_REQUEST_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
  PASSWORD_RESET_TTL_MS,
  createCounterLimit,
  hashPasswordResetToken,
  registerPasswordResetRoutes,
} from "./passwordReset.ts";

function tokenFromUrl(url: string) {
  return decodeURIComponent(new URL(url).searchParams.get("token") ?? "");
}

async function withResetApp(
  options: {
    storage?: MemStorage;
    now?: () => number;
    mailer?: { sendPasswordReset(to: string, resetUrl: string): Promise<void> };
    emailMax?: number;
    ipMax?: number;
    isProduction?: boolean;
  },
  run: (baseUrl: string, storage: MemStorage, sent: Array<{ to: string; url: string }>) => Promise<void>,
) {
  const storage = options.storage ?? new MemStorage();
  const sent: Array<{ to: string; url: string }> = [];
  const mailer = options.mailer ?? {
    async sendPasswordReset(to: string, url: string) {
      sent.push({ to, url });
    },
  };
  const app = express();
  app.use(express.json());
  registerPasswordResetRoutes(app, {
    storage,
    mailer,
    now: options.now ?? (() => 1_700_000_000_000),
    ttlMs: PASSWORD_RESET_TTL_MS,
    resolveAppBaseUrl: () => "https://app.test",
    isProduction: options.isProduction ?? false,
    ipLimit: createCounterLimit(options.ipMax ?? 20, 15 * 60 * 1000),
    emailLimit: createCounterLimit(options.emailMax ?? 20, 15 * 60 * 1000),
  });

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await run(`http://127.0.0.1:${port}`, storage, sent);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("forgot-password stores only a token hash and returns 404 for unknown emails", async () => {
  const storage = new MemStorage();
  const passwordHash = await bcrypt.hash("old-password", 10);
  const user = await storage.createUser({
    email: "Owner@Example.com",
    password: passwordHash,
    tokenName: "SOUL",
    walletAddress: null,
  });

  await withResetApp({ storage }, async (baseUrl, activeStorage, sent) => {
    const known = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com" }),
    });
    const unknown = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "missing@example.com" }),
    });
    const knownBody = await known.json();
    const unknownBody = await unknown.json();

    assert.equal(known.status, 200);
    assert.equal(unknown.status, 404);
    assert.equal(knownBody.message, PASSWORD_RESET_REQUEST_MESSAGE);
    assert.equal(unknownBody.message, PASSWORD_RESET_EMAIL_NOT_FOUND_MESSAGE);
    assert.equal(unknownBody.code, PASSWORD_RESET_EMAIL_NOT_FOUND_CODE);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "Owner@Example.com");
    assert.equal(JSON.stringify(knownBody).includes("token"), false);
    assert.equal(JSON.stringify(unknownBody).includes("token"), false);

    const token = tokenFromUrl(sent[0].url);
    assert.ok(token.length >= 20);
    const stored = await activeStorage.findPasswordResetToken(hashPasswordResetToken(token));
    assert.ok(stored);
    assert.equal(stored?.userId, user.id);
    assert.equal(stored?.tokenHash === token, false);
    assert.equal(await activeStorage.findPasswordResetToken(token), undefined);
    assert.equal(stored?.tokenHash, createHash("sha256").update(token).digest("hex"));
  });
});

test("expired and already used tokens cannot reset the password", async () => {
  const storage = new MemStorage();
  const oldHash = await bcrypt.hash("old-password", 10);
  await storage.createUser({
    email: "user@example.com",
    password: oldHash,
    tokenName: "SOUL",
    walletAddress: null,
  });
  let now = 1_700_000_000_000;

  await withResetApp({ storage, now: () => now }, async (baseUrl, activeStorage, sent) => {
    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com" }),
    });
    const token = tokenFromUrl(sent[0].url);
    now += PASSWORD_RESET_TTL_MS + 1000;

    const expired = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, password: "new-password" }),
    });
    const expiredBody = await expired.json();
    assert.equal(expired.status, 400);
    assert.equal(expiredBody.message, PASSWORD_RESET_INVALID_MESSAGE);

    const user = await activeStorage.findUserByEmail("user@example.com");
    assert.equal(await bcrypt.compare("old-password", user?.password ?? ""), true);
    assert.equal((await activeStorage.findPasswordResetToken(hashPasswordResetToken(token)))?.usedAt, null);
  });
});

test("reset flow updates the password once, drops other sessions, and ignores a second use", async () => {
  const storage = new MemStorage();
  const oldHash = await bcrypt.hash("old-password", 10);
  const user = await storage.createUser({
    email: "user@example.com",
    password: oldHash,
    tokenName: "SOUL",
    walletAddress: null,
  });
  const session = await storage.createAuthSession(user.id, new Date(Date.now() + 60_000));

  await withResetApp({ storage }, async (baseUrl, activeStorage, sent) => {
    const short = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "x".repeat(24), password: "short" }),
    });
    assert.equal(short.status, 400);

    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com" }),
    });
    const firstToken = tokenFromUrl(sent[0].url);
    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com" }),
    });
    const latestToken = tokenFromUrl(sent[1].url);

    const stale = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: firstToken, password: "another-password" }),
    });
    assert.equal(stale.status, 400);

    const reset = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: latestToken, password: "new-password" }),
    });
    const resetBody = await reset.json();
    assert.equal(reset.status, 200);
    assert.equal(resetBody.message, PASSWORD_RESET_SUCCESS_MESSAGE);

    const again = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: latestToken, password: "third-password" }),
    });
    assert.equal(again.status, 400);
    assert.equal((await again.json()).message, PASSWORD_RESET_INVALID_MESSAGE);

    const updated = await activeStorage.findUserByEmail("user@example.com");
    assert.equal(await bcrypt.compare("new-password", updated?.password ?? ""), true);
    assert.equal(await bcrypt.compare("old-password", updated?.password ?? ""), false);
    assert.equal(await bcrypt.compare("another-password", updated?.password ?? ""), false);
    assert.equal(await activeStorage.getUserBySessionToken(session.token), undefined);
    assert.ok((await activeStorage.findPasswordResetToken(hashPasswordResetToken(latestToken)))?.usedAt);
  });
});

test("email and IP rate limits share one response and do not send mail", async () => {
  await withResetApp({ emailMax: 1 }, async (baseUrl, _storage, sent) => {
    const first = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "missing@example.com" }),
    });
    const second = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "missing@example.com" }),
    });
    assert.equal(first.status, 404);
    assert.equal((await first.json()).code, PASSWORD_RESET_EMAIL_NOT_FOUND_CODE);
    assert.equal(second.status, 429);
    assert.equal((await second.json()).message, PASSWORD_RESET_RATE_LIMIT_MESSAGE);
    assert.equal(sent.length, 0);
  });

  await withResetApp({ ipMax: 1, emailMax: 10 }, async (baseUrl) => {
    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "one@example.com" }),
    });
    const blocked = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "two@example.com" }),
    });
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json()).message, PASSWORD_RESET_RATE_LIMIT_MESSAGE);
  });
});

test("a failing mailer still returns a successful reset confirmation", async () => {
  const storage = new MemStorage();
  await storage.createUser({
    email: "user@example.com",
    password: await bcrypt.hash("old-password", 10),
    tokenName: "SOUL",
    walletAddress: null,
  });

  await withResetApp({
    storage,
    mailer: {
      async sendPasswordReset() {
        throw new Error("smtp down");
      },
    },
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com" }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).message, PASSWORD_RESET_REQUEST_MESSAGE);
  });
});

test("unconfigured SMTP does not throw and logs the link only outside production", async () => {
  const previous = {
    host: process.env.SMTP_HOST,
    from: process.env.SMTP_FROM,
    user: process.env.SMTP_USER,
    nodeEnv: process.env.NODE_ENV,
  };
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;
  delete process.env.SMTP_USER;

  const warnings: string[] = [];
  const infos: string[] = [];
  const originalWarn = console.warn;
  const originalInfo = console.info;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  console.info = (...args: unknown[]) => {
    infos.push(args.map(String).join(" "));
  };

  try {
    process.env.NODE_ENV = "development";
    await createMailer().sendPasswordReset("user@example.com", "https://app.test/reset-password?token=dev-token");
    assert.ok(warnings.some((line) => line.includes("SMTP is not configured")));
    assert.ok(infos.some((line) => line.includes("dev-token")));

    warnings.length = 0;
    infos.length = 0;
    process.env.NODE_ENV = "production";
    await createMailer().sendPasswordReset("user@example.com", "https://app.test/reset-password?token=prod-token");
    assert.ok(warnings.some((line) => line.includes("SMTP is not configured")));
    assert.equal(infos.some((line) => line.includes("prod-token") || line.includes("reset-password")), false);
  } finally {
    console.warn = originalWarn;
    console.info = originalInfo;
    if (previous.host === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previous.host;
    if (previous.from === undefined) delete process.env.SMTP_FROM;
    else process.env.SMTP_FROM = previous.from;
    if (previous.user === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = previous.user;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
  }
});
