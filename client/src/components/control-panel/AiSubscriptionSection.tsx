import { useState } from "react";
import { ChevronDown, Crown, Sparkles, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { usePremiumSubscription } from "@/lib/premium";
import type { AiGoalAnalysisResult, ControlPanelText } from "./types";

interface AiSubscriptionSectionProps {
  t: ControlPanelText;
  isAuthenticated: boolean;
  hasGoal: boolean;
  eventCount: number;
  onRunAiAnalysis: () => void;
  onAddEvent: () => void;
  onSetGoal: () => void;
  aiGoalAnalysis: AiGoalAnalysisResult | null;
  isLoadingAiGoalAnalysis: boolean;
  aiGoalAnalysisError?: string | null;
}

function goalButtonLabel(label: string) {
  if (label === "Set goal" || label === "Edit goal") return "Set goal";
  return "Поставить цель";
}

export function AiSubscriptionSection({
  t,
  isAuthenticated,
  hasGoal,
  eventCount,
  onRunAiAnalysis,
  onAddEvent,
  onSetGoal,
  aiGoalAnalysis,
  isLoadingAiGoalAnalysis,
  aiGoalAnalysisError,
}: AiSubscriptionSectionProps) {
  const { language } = useLanguage();
  const { subscription, isPremium, isLoading, unlockPremium, isUnlocking, unlockError } = usePremiumSubscription(isAuthenticated);
  const [open, setOpen] = useState(false);
  const hasEvents = eventCount > 0;
  const starterSteps = [t.aiStarter1, t.aiStarter2, t.aiStarter3];

  const copy = language === "ru"
    ? {
        subscription: "Подписка",
        aiTitle: "Анализ AI",
        active: "Активна",
        unlock: "Открыть Premium",
        loading: "Проверяем доступ",
        price: "500 Stars / 30 дней",
        until: "До",
        signIn: "Войдите, чтобы открыть",
        error: "Не удалось открыть оплату. Проверь настройки Telegram-бота.",
      }
    : {
        subscription: "Subscription",
        aiTitle: "AI analysis",
        active: "Active",
        unlock: "Unlock Premium",
        loading: "Checking access",
        price: "500 Stars / 30 days",
        until: "Until",
        signIn: "Sign in to unlock",
        error: "Could not open payment. Check Telegram bot settings.",
      };

  const expiresAt = subscription?.subscription?.expiresAt
    ? new Intl.DateTimeFormat(language === "ru" ? "ru-RU" : "en-US", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(subscription.subscription.expiresAt))
    : null;

  const status = !isAuthenticated
    ? copy.signIn
    : isLoading
      ? copy.loading
      : isPremium && expiresAt
        ? `${copy.until} ${expiresAt}`
        : copy.price;

  return (
    <section className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0e11]" data-testid="ai-subscription-section">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5" data-testid="premium-section">
        <div className="flex min-w-[9.5rem] flex-1 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#f0b90b] text-black">
            <Crown className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold leading-tight text-white">{copy.subscription}</span>
            <span className="mt-0.5 block text-[12px] leading-snug text-[#848e9c]">{status}</span>
          </span>
        </div>
        {isAuthenticated && isPremium ? (
          <span className="rounded-full bg-[#13281f] px-2.5 py-1 text-[12px] font-semibold leading-none text-[#20b26c]">{copy.active}</span>
        ) : null}
        {isAuthenticated && !isPremium ? (
          <Button
            type="button"
            size="sm"
            onClick={() => unlockPremium()}
            disabled={isUnlocking || isLoading}
            className="h-8 shrink-0 whitespace-nowrap bg-[#f0b90b] px-3 text-[12px] font-semibold text-black hover:bg-[#f8d12f]"
            data-testid="button-unlock-premium"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            {isUnlocking ? "..." : copy.unlock}
          </Button>
        ) : null}
      </div>
      {unlockError ? <p className="px-3 pb-2 text-[12px] leading-snug text-[#f6465d]">{copy.error}</p> : null}

      <div className="border-t border-white/10" data-testid="ai-analysis-panel">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left"
          data-testid="button-toggle-ai-analysis"
        >
          <span className="text-[13px] font-semibold leading-tight text-white">{copy.aiTitle}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-[#848e9c] transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
        <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
          <div className="overflow-hidden">
            <div className="space-y-3 border-t border-white/10 px-3 py-3">
              <p className="text-xs leading-relaxed text-[#d7f7e3]">{t.aiAnalyzeHint}</p>

              {!hasGoal ? (
                <div className="space-y-3" data-testid="ai-no-goal">
                  <p className="text-sm leading-relaxed text-[#e8fff1]">{t.aiSetGoalHint}</p>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-[#36C98B] text-[#042117] hover:bg-[#36C98B]/90"
                    onClick={onSetGoal}
                    data-testid="button-ai-set-goal"
                  >
                    <Target className="mr-1.5 h-4 w-4" />
                    {goalButtonLabel(t.setGoal)}
                  </Button>
                </div>
              ) : !hasEvents ? (
                <div className="space-y-3" data-testid="ai-no-events">
                  <p className="text-sm leading-relaxed text-[#e8fff1]">{t.aiNoEventsHint}</p>
                  <StarterSteps title={t.nextSteps} steps={starterSteps} />
                  <Button
                    type="button"
                    size="sm"
                    className="bg-[#36C98B] text-[#042117] hover:bg-[#36C98B]/90"
                    onClick={onAddEvent}
                    data-testid="button-ai-add-event"
                  >
                    {t.aiAddEvent}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#36C98B] text-[#042117] hover:bg-[#36C98B]/90"
                  onClick={onRunAiAnalysis}
                  disabled={isLoadingAiGoalAnalysis}
                  data-testid="button-run-ai-analysis"
                >
                  {isLoadingAiGoalAnalysis ? t.aiLoading : t.aiAnalyze}
                </Button>
              )}

              {hasGoal && hasEvents && aiGoalAnalysisError ? (
                <p className="rounded-md border border-white/10 bg-white/5 p-3 text-sm leading-relaxed text-[#e8fff1]" data-testid="ai-analysis-error">
                  {aiGoalAnalysisError}
                </p>
              ) : null}

              {hasGoal && hasEvents && aiGoalAnalysis ? (
                <div className="space-y-3" data-testid="ai-analysis-results">
                  <p className="text-sm leading-relaxed text-white">{aiGoalAnalysis.summary}</p>
                  {aiGoalAnalysis.toward.length === 0 ? (
                    <p className="rounded-md border border-white/10 bg-white/5 p-3 text-sm leading-relaxed text-[#e8fff1]" data-testid="ai-no-toward">
                      {t.aiNoToward}
                    </p>
                  ) : (
                    <DirectionList title={t.aiCloser} tone="positive" items={aiGoalAnalysis.toward} testId="ai-toward-list" />
                  )}
                  {aiGoalAnalysis.away.length > 0 ? (
                    <DirectionList title={t.aiFurther} tone="negative" items={aiGoalAnalysis.away} testId="ai-away-list" />
                  ) : null}
                  {aiGoalAnalysis.suggestions.length > 0 ? <StarterSteps title={t.nextSteps} steps={aiGoalAnalysis.suggestions} /> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StarterSteps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="rounded-md border border-primary/25 bg-primary/10 p-3" data-testid="ai-suggestions">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">{title}</p>
      <ul className="mt-2 space-y-1.5 text-sm text-foreground">
        {steps.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

function DirectionList({
  title,
  tone,
  items,
  testId,
}: {
  title: string;
  tone: "positive" | "negative";
  items: AiGoalAnalysisResult["toward"];
  testId: string;
}) {
  const toneClasses = tone === "positive"
    ? "border-positive/30 bg-positive/10 text-positive"
    : "border-negative/30 bg-negative/10 text-negative";
  const itemClasses = tone === "positive" ? "border-positive/20 text-positive" : "border-negative/20 text-negative";

  return (
    <div className={`rounded-md border p-3 ${toneClasses}`} data-testid={testId}>
      <p className="text-xs font-semibold uppercase tracking-wide">{title}</p>
      <div className="mt-2 space-y-2">
        {items.map((item) => (
          <div key={item.eventId} className={`rounded-md border bg-black/25 p-2 ${itemClasses}`} data-testid={`${testId}-${item.eventId}`}>
            <p className="text-sm font-semibold">{item.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#e8fff1]">{item.explanation}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
