import type { NextFunction, Request, Response } from "express";

interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix?: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const csrfExemptPaths = new Set(["/api/payments/telegram/webhook"]);

export function createRateLimiter(options: RateLimitOptions) {
  const store = new Map<string, RateLimitEntry>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (store.size > 5000) {
      for (const [key, entry] of Array.from(store.entries())) {
        if (entry.resetAt <= now) {
          store.delete(key);
        }
      }
    }

    const key = `${options.keyPrefix ?? req.path}:${req.ip}`;
    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", retryAfterSeconds.toString());
      res.status(429).json({ message: "Too many requests. Please try again later." });
      return;
    }

    existing.count += 1;
    next();
  };
}

export function setSecurityHeaders(_req: Request, res: Response, next: NextFunction) {
  const isProduction = process.env.NODE_ENV === "production";
  const csp = [
    "default-src 'self'",
    "img-src 'self' data: blob: https://www.google-analytics.com https://stats.g.doubleclick.net",
    "media-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    isProduction
      ? "script-src 'self' https://www.googletagmanager.com"
      : "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
    "connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://stats.g.doubleclick.net",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");

  if (isProduction) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }

  next();
}

function isSameOrigin(candidate: string, req: Request) {
  try {
    const candidateUrl = new URL(candidate);
    const host = req.get("host");
    const protocol = req.secure || req.get("x-forwarded-proto") === "https" ? "https:" : "http:";
    return candidateUrl.host === host && candidateUrl.protocol === protocol;
  } catch {
    return false;
  }
}

export function enforceSameOriginOnMutations(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api") || safeMethods.has(req.method.toUpperCase())) {
    next();
    return;
  }

  if (csrfExemptPaths.has(req.path)) {
    next();
    return;
  }

  const origin = req.get("origin");
  const referer = req.get("referer");
  const contentType = (req.get("content-type") || "").toLowerCase();

  if (origin && !isSameOrigin(origin, req)) {
    res.status(403).json({ message: "Cross-site requests are not allowed" });
    return;
  }

  if (!origin && referer && !isSameOrigin(referer, req)) {
    res.status(403).json({ message: "Cross-site requests are not allowed" });
    return;
  }

  if (contentType.startsWith("application/x-www-form-urlencoded") || contentType.startsWith("multipart/form-data")) {
    res.status(403).json({ message: "Cross-site requests are not allowed" });
    return;
  }

  next();
}

export function sanitizeErrorForLog(error: unknown) {
  if (!error || typeof error !== "object") {
    return error;
  }

  const record = error as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {
    name: record.name,
    message: record.message,
    status: record.status ?? record.statusCode,
    type: record.type,
  };
  return sanitized;
}

export function publicErrorMessage(error: { status?: number; statusCode?: number; message?: string }, isProduction: boolean) {
  const status = error.status || error.statusCode || 500;
  if (isProduction && status >= 500) {
    return "Internal Server Error";
  }
  if (isProduction && status < 500) {
    return status === 413 ? "Request is too large" : "Invalid request";
  }
  return error.message || "Internal Server Error";
}
