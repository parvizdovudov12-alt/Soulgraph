import express, { type NextFunction, type Request, type Response } from "express";
import { registerRoutes } from "./routes";
import { storage, storageReady } from "./storage";
import "./types";
import { setupVite, serveStatic, log } from "./vite";
import {
  createRateLimiter,
  enforceSameOriginOnMutations,
  publicErrorMessage,
  sanitizeErrorForLog,
  setSecurityHeaders,
} from "./httpSecurity";

export interface SoulgraphAppOptions {
  includeFrontend?: boolean;
}

function getCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }

  const prefix = `${cookieName}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }

  return null;
}

export async function createSoulgraphApp(options: SoulgraphAppOptions = {}) {
  const { includeFrontend = false } = options;
  const app = express();
  const isProduction = process.env.NODE_ENV === "production";
  const useSecureCookies = process.env.COOKIE_SECURE === "true";
  const authCookieName = "soulgraph_auth";

  if (isProduction || process.env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }

  app.disable("x-powered-by");
  app.use(setSecurityHeaders);
  app.use(enforceSameOriginOnMutations);
  app.use(express.json({ limit: "3mb" }));
  app.use(express.urlencoded({ extended: false, limit: "32kb" }));

  const apiRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 300, keyPrefix: "api" });
  const authRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 15 });
  const aiRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
  const paymentRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });
  const uploadRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
  const searchRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 40, keyPrefix: "search" });

  app.use("/api", apiRateLimiter);
  app.use("/api/auth/register", authRateLimiter);
  app.use("/api/auth/login-email", authRateLimiter);
  app.use("/api/auth/verify", authRateLimiter);
  app.use("/api/auth/2fa/verify-login", authRateLimiter);
  app.use("/api/auth/2fa/setup", authRateLimiter);
  app.use("/api/auth/2fa/enable", authRateLimiter);
  app.use("/api/auth/2fa/disable", authRateLimiter);
  app.use("/api/auth/nonce", authRateLimiter);
  app.use("/api/auth/forgot-password", authRateLimiter);
  app.use("/api/auth/reset-password", authRateLimiter);
  app.use("/api/payments/telegram/create-invoice", paymentRateLimiter);
  app.use("/api/payments/telegram/webhook", paymentRateLimiter);
  app.use("/api/goal-analysis/ai", aiRateLimiter);
  app.use("/api/life-advisor/analyze", aiRateLimiter);
  app.use("/api/life-advisor/ask", aiRateLimiter);
  app.use("/api/users/avatar", uploadRateLimiter);
  app.use("/api/social/search", searchRateLimiter);

  app.use(async (req, res, next) => {
    const token = getCookieValue(req.headers.cookie, authCookieName);
    req.session = {
      destroy: (callback) => {
        if (!token) {
          res.clearCookie(authCookieName, {
            httpOnly: true,
            sameSite: "lax",
            secure: useSecureCookies,
            path: "/",
          });
          callback();
          return;
        }

        storage.deleteAuthSession(token)
          .then(() => {
            req.session.userId = undefined;
            res.clearCookie(authCookieName, {
              httpOnly: true,
              sameSite: "lax",
              secure: useSecureCookies,
              path: "/",
            });
            callback();
          })
          .catch((error) => callback(error instanceof Error ? error : new Error("Failed to destroy session")));
      },
    };

    if (!token) {
      next();
      return;
    }

    try {
      const user = await storage.getUserBySessionToken(token);
      if (!user) {
        res.clearCookie(authCookieName, {
          httpOnly: true,
          sameSite: "lax",
          secure: useSecureCookies,
          path: "/",
        });
        next();
        return;
      }

      req.session.userId = user.id;
      next();
    } catch (error) {
      next(error);
    }
  });

  app.use((req, res, next) => {
    const start = Date.now();
    const pathName = req.path;
    let capturedJsonResponse: unknown;

    const originalResJson = res.json.bind(res);
    res.json = function patchedJson(bodyJson: unknown) {
      capturedJsonResponse = bodyJson;
      return originalResJson(bodyJson);
    } as typeof res.json;

    res.on("finish", () => {
      if (!pathName.startsWith("/api")) {
        return;
      }

      const duration = Date.now() - start;
      let logLine = `${req.method} ${pathName} ${res.statusCode} in ${duration}ms`;

      if (
        res.statusCode >= 400 &&
        capturedJsonResponse &&
        typeof capturedJsonResponse === "object" &&
        "message" in (capturedJsonResponse as Record<string, unknown>)
      ) {
        logLine += ` :: ${(capturedJsonResponse as Record<string, unknown>).message}`;
      }

      log(logLine);
    });

    next();
  });

  await storageReady;
  const server = await registerRoutes(app);

  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API route not found" });
  });

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = publicErrorMessage(err, isProduction);

    if (!res.headersSent) {
      res.status(status).json({ message });
    }

    console.error(sanitizeErrorForLog(err));
  });

  if (includeFrontend) {
    if (isProduction) {
      serveStatic(app);
    } else {
      await setupVite(app, server);
    }
  }

  return { app, server };
}
