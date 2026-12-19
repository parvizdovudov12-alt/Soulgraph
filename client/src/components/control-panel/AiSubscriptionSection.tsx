import { useState } from "react";
import { ChevronDown, Target } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { getLocalDayKey } from "@/lib/localDashboardState";
import { useLanguage } from "@/lib/i18n";
import { usePremiumSubscription } from "@/lib/premium";
import type {
  AiGoalAnalysisResult,
  ControlPanelText,
  LifeAdvisorAnalysisResult,
  LifeAdvisorAskResult,
  LifeAdvisorObservation,
} from "./types";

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

function advisorClock() {
  return {
    today: getLocalDayKey(),
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
  };
}

function describeAdvisorError(error: Error, language: "ru" | "en") {
  if (error.message.startsWith("401")) {
    return language === "ru" ? "Войдите, чтобы советник разобрал ваш журнал." : "Sign in so the advisor can review your journal.";
  }
  return language === "ru"
    ? "Не удалось получить разбор. Попробуйте ещё раз чуть позже."
    : "Could not load the review. Please try again in a moment.";
}

export interface PremiumModel {
  isAuthenticated: boolean;
  isPremium: boolean;
  isLoading: boolean;
  isUnlocking: boolean;
  hasError: boolean;
  errorText: string;
  status: string;
  statusTitle: string;
  unlockLabel: string;
  onUnlock: () => void;
}

export function usePremiumModel(isAuthenticated: boolean): PremiumModel {
  const { language } = useLanguage();
  const { subscription, isPremium, isLoading, unlockPremium, isUnlocking, unlockError } = usePremiumSubscription(isAuthenticated);
  const ru = language === "ru";
  const expiresAt = subscription?.subscription?.expiresAt
    ? new Intl.DateTimeFormat(ru ? "ru-RU" : "en-US", { day: "2-digit", month: "short" }).format(new Date(subscription.subscription.expiresAt))
    : null;
  const price = ru ? "500 Stars / 30д" : "500 Stars / 30d";
  const status = !isAuthenticated
    ? (ru ? "Войдите" : "Sign in")
    : isLoading
      ? "..."
      : isPremium && expiresAt
        ? (ru ? `до ${expiresAt}` : `until ${expiresAt}`)
        : price;
  const statusTitle = !isAuthenticated
    ? (ru ? "Войдите, чтобы открыть" : "Sign in to unlock")
    : isLoading
      ? (ru ? "Проверяем доступ" : "Checking access")
      : isPremium && expiresAt
        ? (ru ? `До ${expiresAt}` : `Until ${expiresAt}`)
        : (ru ? "500 Stars / 30 дней" : "500 Stars / 30 days");

  return {
    isAuthenticated,
    isPremium,
    isLoading,
    isUnlocking,
    hasError: Boolean(unlockError),
    errorText: ru
      ? "Не удалось открыть оплату. Проверь настройки Telegram-бота."
      : "Could not open payment. Check Telegram bot settings.",
    status,
    statusTitle,
    unlockLabel: ru ? "Открыть Premium" : "Unlock Premium",
    onUnlock: () => unlockPremium(),
  };
}

export function PremiumButton({ model }: { model: PremiumModel }) {
  if (!model.isAuthenticated) {
    return <div data-testid="premium-section" className="hidden" />;
  }

  if (model.isPremium) {
    return (
      <span
        className="inline-flex h-6 shrink-0 items-center rounded bg-[#f0b90b] px-2 text-[11px] font-semibold leading-none text-black"
        data-testid="premium-section"
        title={model.statusTitle}
      >
        Premium
      </span>
    );
  }

  return (
    <div data-testid="premium-section" className="shrink-0">
      <button
        type="button"
        onClick={model.onUnlock}
        disabled={model.isUnlocking || model.isLoading}
        className="inline-flex h-6 items-center rounded bg-[#f0b90b] px-2 text-[11px] font-semibold leading-none text-black transition hover:bg-[#f8d12f] disabled:opacity-60"
        data-testid="button-unlock-premium"
        aria-label={model.unlockLabel}
        title={model.unlockLabel}
      >
        {model.isUnlocking ? "..." : "Premium"}
      </button>
    </div>
  );
}

export function PremiumStatus({ model }: { model: PremiumModel }) {
  return (
    <span className="shrink-0 whitespace-nowrap text-[11px] leading-none text-[#848e9c]" data-testid="premium-status" title={model.statusTitle}>
      {model.status}
    </span>
  );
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
  const [open, setOpen] = useState(false);
  const [advisorResult, setAdvisorResult] = useState<LifeAdvisorAnalysisResult | null>(null);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const [isLoadingAdvisor, setIsLoadingAdvisor] = useState(false);
  const [question, setQuestion] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const hasEvents = eventCount > 0;
  const starterSteps = [t.aiStarter1, t.aiStarter2, t.aiStarter3];
  const aiTitle = language === "ru" ? "Анализ AI" : "AI analysis";
  const loading = isLoadingAdvisor || isLoadingAiGoalAnalysis;

  const runAdvisor = async () => {
    if (!isAuthenticated) {
      setAdvisorError(t.aiNeedAuth);
      return;
    }

    setIsLoadingAdvisor(true);
    setAdvisorError(null);
    try {
      const response = await apiRequest("POST", "/api/life-advisor/analyze", advisorClock());
      const result = await response.json() as LifeAdvisorAnalysisResult;
      setAdvisorResult(result);
    } catch (error) {
      setAdvisorResult(null);
      setAdvisorError(describeAdvisorError(error instanceof Error ? error : new Error("advisor failed"), language));
    } finally {
      setIsLoadingAdvisor(false);
    }

    if (hasGoal && hasEvents) {
      onRunAiAnalysis();
    }
  };

  const askAdvisor = async () => {
    const trimmed = question.trim();
    if (!trimmed) {
      setAskError(t.aiAskEmpty);
      return;
    }
    if (!isAuthenticated) {
      setAskError(t.aiNeedAuth);
      return;
    }

    setIsAsking(true);
    setAskError(null);
    try {
      const response = await apiRequest("POST", "/api/life-advisor/ask", {
        ...advisorClock(),
        question: trimmed,
      });
      const result = await response.json() as LifeAdvisorAskResult;
      setAskAnswer(result.reply.answer);
    } catch (error) {
      setAskAnswer(null);
      setAskError(describeAdvisorError(error instanceof Error ? error : new Error("advisor failed"), language));
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <section className="border-t border-white/10" data-testid="ai-subscription-section">
      <div data-testid="ai-analysis-panel">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left lg:px-2.5 lg:py-1.5"
          data-testid="button-toggle-ai-analysis"
        >
          <span className="text-[13px] font-medium leading-tight text-white">{aiTitle}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-[#848e9c] transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
        {open ? (
            <div className="space-y-2.5 border-t border-white/10 px-3 py-2.5">
              <p className="text-[11px] leading-snug text-[#848e9c]">{t.aiAnalyzeHint}</p>

              {!isAuthenticated ? (
                <p className="text-[12px] leading-snug text-[#eaecef]" data-testid="ai-need-auth">{t.aiNeedAuth}</p>
              ) : (
                <button
                  type="button"
                  className="inline-flex h-7 items-center rounded-md bg-[#f0b90b] px-2.5 text-[12px] font-semibold text-black disabled:opacity-60"
                  onClick={() => void runAdvisor()}
                  disabled={loading}
                  data-testid="button-run-ai-analysis"
                >
                  {loading ? t.aiLoading : t.aiAnalyze}
                </button>
              )}

              {!hasGoal ? (
                <div className="space-y-2" data-testid="ai-no-goal">
                  <p className="text-[12px] leading-snug text-[#eaecef]">{t.aiSetGoalHint}</p>
                  <button
                    type="button"
                    className="inline-flex h-7 items-center rounded-md border border-white/10 px-2.5 text-[12px] text-[#eaecef]"
                    onClick={onSetGoal}
                    data-testid="button-ai-set-goal"
                  >
                    <Target className="mr-1.5 h-3.5 w-3.5" />
                    {goalButtonLabel(t.setGoal)}
                  </button>
                </div>
              ) : null}

              {!hasEvents ? (
                <div className="space-y-2" data-testid="ai-no-events">
                  <p className="text-[12px] leading-snug text-[#eaecef]">{t.aiNoEventsHint}</p>
                  <StarterSteps title={t.nextSteps} steps={starterSteps} />
                  <button
                    type="button"
                    className="inline-flex h-7 items-center rounded-md bg-[#f0b90b] px-2.5 text-[12px] font-semibold text-black"
                    onClick={onAddEvent}
                    data-testid="button-ai-add-event"
                  >
                    {t.aiAddEvent}
                  </button>
                </div>
              ) : null}

              {advisorError ? (
                <p className="rounded-md border border-white/10 bg-white/[0.03] p-2.5 text-[12px] leading-snug text-[#eaecef]" data-testid="ai-advisor-error">
                  {advisorError}
                </p>
              ) : null}

              {advisorResult ? <AdvisorAnalysisView t={t} result={advisorResult} /> : null}

              {hasGoal && hasEvents && aiGoalAnalysisError ? (
                <p className="rounded-md border border-white/10 bg-white/[0.03] p-2.5 text-[12px] leading-snug text-[#eaecef]" data-testid="ai-analysis-error">
                  {aiGoalAnalysisError}
                </p>
              ) : null}

              {hasGoal && hasEvents && aiGoalAnalysis ? (
                <div className="space-y-2" data-testid="ai-analysis-results">
                  <p className="text-[13px] leading-snug text-white">{aiGoalAnalysis.summary}</p>
                  {aiGoalAnalysis.toward.length === 0 ? (
                    <p className="rounded-md border border-white/10 bg-white/[0.03] p-2.5 text-[12px] leading-snug text-[#eaecef]" data-testid="ai-no-toward">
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

              {isAuthenticated ? (
                <form
                  className="space-y-1.5"
                  data-testid="ai-advisor-ask"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void askAdvisor();
                  }}
                >
                  <p className="text-[11px] leading-snug text-[#848e9c]">{t.aiAdvisorHint}</p>
                  <div className="flex gap-1.5">
                    <input
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      placeholder={t.aiAskPlaceholder}
                      className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none transition focus:border-[#f0b90b]"
                      data-testid="input-ai-advisor-question"
                    />
                    <button
                      type="submit"
                      disabled={isAsking}
                      className="h-8 shrink-0 rounded-md bg-[#f0b90b] px-2.5 text-[12px] font-semibold text-black disabled:opacity-60"
                      data-testid="button-ai-advisor-ask"
                    >
                      {isAsking ? t.aiAsking : t.aiAsk}
                    </button>
                  </div>
                  {askError ? <p className="text-[12px] leading-snug text-[#f6465d]" data-testid="ai-advisor-ask-error">{askError}</p> : null}
                  {askAnswer ? (
                    <p className="rounded-md border border-white/10 bg-white/[0.03] p-2.5 text-[12px] leading-snug text-[#eaecef]" data-testid="ai-advisor-answer">
                      {askAnswer}
                    </p>
                  ) : null}
                </form>
              ) : null}
            </div>
        ) : null}
      </div>
    </section>
  );
}

function AdvisorAnalysisView({ t, result }: { t: ControlPanelText; result: LifeAdvisorAnalysisResult }) {
  const analysis = result.analysis;
  return (
    <div className="space-y-2" data-testid="ai-advisor-results">
      <div>
        <p className="text-[13px] font-semibold leading-snug text-white">{analysis.headline}</p>
        <p className="mt-1 text-[12px] leading-snug text-[#eaecef]">{analysis.summary}</p>
        <p className="mt-1 text-[10px] uppercase tracking-wide text-[#848e9c]">
          {analysis.source === "engine+llm" ? t.aiSourceLlm : t.aiSourceEngine}
        </p>
      </div>
      <ObservationList title={t.aiObservations} items={analysis.observations} testId="ai-advisor-observations" />
      <ObservationList title={t.aiLeaks} items={analysis.leaks} testId="ai-advisor-leaks" />
      {analysis.goals.length > 0 ? (
        <div className="rounded-md border border-white/10 bg-white/[0.03] p-2.5" data-testid="ai-advisor-goals">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">{t.aiGoals}</p>
          <div className="mt-1.5 space-y-1.5">
            {analysis.goals.map((goal) => (
              <div key={goal.title}>
                <p className="text-[12px] font-medium text-white">{goal.title}</p>
                <p className="text-[11px] leading-snug text-[#eaecef]">{goal.assessment}</p>
                <p className="text-[11px] leading-snug text-[#848e9c]">{goal.recommendation}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <PlanList title={t.aiTomorrow} steps={analysis.tomorrow} testId="ai-advisor-tomorrow" />
      <PlanList title={t.aiWeekPlan} steps={analysis.weekPlan} testId="ai-advisor-week" />
    </div>
  );
}

function ObservationList({ title, items, testId }: { title: string; items: LifeAdvisorObservation[]; testId: string }) {
  if (items.length === 0) return null;

  return (
    <div className="rounded-md border border-white/10 bg-white/[0.03] p-2.5" data-testid={testId}>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">{title}</p>
      <div className="mt-1.5 space-y-1.5">
        {items.map((item) => (
          <div key={`${item.title}-${item.detail}`}>
            <p className={`text-[12px] font-medium ${item.tone === "warn" ? "text-[#f0b90b]" : item.tone === "good" ? "text-[#20b26c]" : "text-white"}`}>
              {item.title}
            </p>
            <p className="text-[11px] leading-snug text-[#eaecef]">{item.detail}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function StarterSteps({ title, steps }: { title: string; steps: string[] }) {
  return <PlanList title={title} steps={steps} testId="ai-suggestions" />;
}

function PlanList({ title, steps, testId }: { title: string; steps: string[]; testId: string }) {
  if (steps.length === 0) return null;

  return (
    <div className="rounded-md border border-white/10 bg-white/[0.03] p-2.5" data-testid={testId}>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">{title}</p>
      <ul className="mt-1.5 space-y-1 text-[12px] leading-snug text-[#eaecef]">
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
    ? "border-[#20b26c]/30 bg-[#13281f] text-[#20b26c]"
    : "border-[#f6465d]/30 bg-[#2a1518] text-[#f6465d]";

  return (
    <div className={`rounded-md border p-2.5 ${toneClasses}`} data-testid={testId}>
      <p className="text-[10px] font-semibold uppercase tracking-wide">{title}</p>
      <div className="mt-1.5 space-y-1.5">
        {items.map((item) => (
          <div key={item.eventId} className="rounded-md border border-white/10 bg-black/30 p-2" data-testid={`${testId}-${item.eventId}`}>
            <p className="text-[12px] font-semibold">{item.title}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-[#eaecef]">{item.explanation}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
