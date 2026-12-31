import nodemailer from "nodemailer";

export interface PasswordResetMailer {
  sendPasswordReset(to: string, resetUrl: string): Promise<void>;
  /** False when SMTP_HOST/SMTP_FROM are missing, so sendPasswordReset silently skips sending. */
  isConfigured?(): boolean;
}

function isProduction() {
  return process.env.NODE_ENV === "production";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function logDevelopmentLink(resetUrl: string) {
  if (!isProduction()) {
    console.info(`Password reset link (development only): ${resetUrl}`);
  }
}

export function createMailer(): PasswordResetMailer {
  return {
    isConfigured() {
      const host = process.env.SMTP_HOST?.trim();
      const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();
      const port = Number(process.env.SMTP_PORT || 587);
      return Boolean(host && from && Number.isFinite(port));
    },
    async sendPasswordReset(to, resetUrl) {
      const host = process.env.SMTP_HOST?.trim();
      const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();
      const port = Number(process.env.SMTP_PORT || 587);
      const user = process.env.SMTP_USER?.trim();
      const pass = process.env.SMTP_PASS;

      if (!host || !from || !Number.isFinite(port)) {
        console.warn("SMTP is not configured (SMTP_HOST, SMTP_FROM). Password reset email was not sent.");
        logDevelopmentLink(resetUrl);
        return;
      }

      const transport = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user ? { user, pass: pass ?? "" } : undefined,
      });

      const text = [
        "Здравствуйте!",
        "",
        "Вы запросили сброс пароля в Soulgraph.",
        "Ссылка действует 45 минут и сработает только один раз:",
        resetUrl,
        "",
        "Если вы не запрашивали сброс, просто проигнорируйте это письмо.",
      ].join("\n");

      const safeUrl = escapeHtml(resetUrl);
      const html = `<!doctype html>
<html lang="ru">
  <body style="margin:0;background:#0b0e11;color:#eaecef;font-family:Arial,sans-serif;">
    <div style="max-width:520px;margin:0 auto;padding:32px 24px;">
      <p style="margin:0 0 12px;font-size:18px;">Здравствуйте!</p>
      <p style="margin:0 0 16px;line-height:1.5;color:#b7bdc6;">Вы запросили сброс пароля в Soulgraph. Ссылка действует 45 минут и сработает только один раз.</p>
      <p style="margin:0 0 20px;"><a href="${safeUrl}" style="display:inline-block;background:#f7a600;color:#1a1a1a;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">Сбросить пароль</a></p>
      <p style="margin:0;line-height:1.5;color:#848e9c;font-size:13px;">Если вы не запрашивали сброс, просто проигнорируйте это письмо.</p>
    </div>
  </body>
</html>`;

      try {
        await transport.sendMail({
          from,
          to,
          subject: "Сброс пароля Soulgraph",
          text,
          html,
        });
      } catch (error) {
        console.warn("Password reset email failed to send.");
        logDevelopmentLink(resetUrl);
        throw error;
      }
    },
  };
}
