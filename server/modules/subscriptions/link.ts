import { createHmac, timingSafeEqual } from "crypto";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isEmailLike(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function createStartPayload(userId: string, secret: string): string {
  const compactId = userId.replace(/-/g, "").toLowerCase();
  const signature = createHmac("sha256", secret).update(`sub:${userId}`).digest("hex").slice(0, 16);
  return `s${compactId}${signature}`;
}

export function parseStartPayload(payload: string, secret: string): { userId?: string; email?: string } | null {
  const trimmed = payload.trim();
  if (!trimmed) {
    return null;
  }

  if (isEmailLike(trimmed)) {
    return { email: trimmed.toLowerCase() };
  }

  if (UUID_PATTERN.test(trimmed)) {
    return { userId: trimmed.toLowerCase() };
  }

  const signed = /^s([0-9a-f]{32})([0-9a-f]{16})$/i.exec(trimmed);
  if (signed) {
    const compactId = signed[1].toLowerCase();
    const userId = [
      compactId.slice(0, 8),
      compactId.slice(8, 12),
      compactId.slice(12, 16),
      compactId.slice(16, 20),
      compactId.slice(20),
    ].join("-");
    const expected = createHmac("sha256", secret).update(`sub:${userId}`).digest("hex").slice(0, 16);
    const left = Buffer.from(signed[2].toLowerCase(), "utf8");
    const right = Buffer.from(expected, "utf8");
    if (left.length === right.length && timingSafeEqual(left, right)) {
      return { userId };
    }
    return null;
  }

  if (trimmed.startsWith("e") && trimmed.length > 1) {
    try {
      const email = Buffer.from(trimmed.slice(1), "base64url").toString("utf8").trim().toLowerCase();
      if (isEmailLike(email)) {
        return { email };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function formatRuDate(date: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Moscow",
  }).format(date);
}

export function isAdminChat(adminChatId: string, chatId: string, fromId?: string): boolean {
  if (!adminChatId) {
    return false;
  }
  return chatId === adminChatId || (!!fromId && fromId === adminChatId);
}
