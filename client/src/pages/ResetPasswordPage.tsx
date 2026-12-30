import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useLanguage } from "@/lib/i18n";
import LanguageSwitcher from "@/components/LanguageSwitcher";

interface ResetPasswordPageProps {
  onDone: () => void;
}

function readMessage(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : "";
  const jsonStart = raw.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as { message?: string };
      if (parsed.message) return parsed.message;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export default function ResetPasswordPage({ onDone }: ResetPasswordPageProps) {
  const { language } = useLanguage();
  const token = new URLSearchParams(window.location.search).get("token")?.trim() ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const copy = language === "ru"
    ? {
        title: "Новый пароль",
        description: "Придумайте пароль не короче 8 символов. Ссылка сработает один раз.",
        password: "Новый пароль",
        confirm: "Повторите пароль",
        placeholder: "Минимум 8 символов",
        submit: "Сохранить пароль",
        saving: "Сохраняем...",
        login: "Войти",
        missing: "В ссылке нет кода сброса. Запросите письмо ещё раз.",
        mismatch: "Пароли не совпадают",
        short: "Пароль должен содержать минимум 8 символов",
        failed: "Не удалось обновить пароль. Запросите ссылку ещё раз.",
      }
    : {
        title: "New password",
        description: "Choose a password of at least 8 characters. The link works once.",
        password: "New password",
        confirm: "Confirm password",
        placeholder: "At least 8 characters",
        submit: "Save password",
        saving: "Saving...",
        login: "Sign in",
        missing: "This link has no reset code. Request the email again.",
        mismatch: "Passwords do not match",
        short: "Password must be at least 8 characters",
        failed: "Could not update the password. Request a new link.",
      };

  const finish = () => {
    queryClient.setQueryData(["/api/auth/me"], null);
    onDone();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!token) {
      setError(copy.missing);
      return;
    }
    if (password.length < 8 || password.length > 200) {
      setError(copy.short);
      return;
    }
    if (password !== confirmPassword) {
      setError(copy.mismatch);
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiRequest("POST", "/api/auth/reset-password", { token, password });
      const body = await response.json() as { message?: string };
      setSuccess(body.message || (language === "ru" ? "Пароль обновлён. Войдите с новым паролем." : "Password updated. Sign in with the new password."));
      window.setTimeout(() => finish(), 1800);
    } catch (submitError) {
      setError(readMessage(submitError, copy.failed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-dvh overflow-y-auto bg-[#090c0f] px-4 py-[max(2rem,env(safe-area-inset-top))] text-white">
      <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-20">
        <LanguageSwitcher />
      </div>
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-md items-center">
        <Card className="w-full border-white/10 bg-[#12161c]/95 shadow-[0_22px_70px_rgba(0,0,0,0.42)]">
          <CardHeader>
            <CardTitle className="text-2xl text-white">{copy.title}</CardTitle>
            <CardDescription className="text-white/60">{copy.description}</CardDescription>
          </CardHeader>
          <CardContent>
            {success ? (
              <div className="space-y-4" data-testid="reset-password-success">
                <p className="text-sm leading-relaxed text-[#9af6c2]">{success}</p>
                <Button type="button" className="w-full" onClick={finish} data-testid="button-reset-go-login">
                  {copy.login}
                </Button>
              </div>
            ) : (
              <form className="space-y-4" onSubmit={submit} data-testid="reset-password-form">
                {!token ? <p className="text-sm text-[#ef454a]">{copy.missing}</p> : null}
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="reset-password">{copy.password}</label>
                  <Input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={copy.placeholder}
                    className="h-11 text-base"
                    data-testid="input-reset-password"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="reset-password-confirm">{copy.confirm}</label>
                  <Input
                    id="reset-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder={copy.placeholder}
                    className="h-11 text-base"
                    data-testid="input-reset-password-confirm"
                  />
                </div>
                {error ? <p className="text-sm text-[#ef454a]" data-testid="reset-password-error">{error}</p> : null}
                <Button type="submit" className="w-full" disabled={submitting || !token} data-testid="button-reset-password-submit">
                  {submitting ? copy.saving : copy.submit}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
