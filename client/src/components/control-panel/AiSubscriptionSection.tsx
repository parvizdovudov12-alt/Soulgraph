import { useState } from "react";
import { ChevronDown, Sparkles, Target } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/lib/i18n";
import { usePremiumSubscription } from "@/lib/premium";
import type { LifeAdvisorController } from "@/hooks/useLifeAdvisor";
import type {
  ControlPanelText,
  LifeAdvisorAnalysisResult,
} from "./types";

interface AiSubscriptionSectionProps {
  t: ControlPanelText;
  isAuthenticated: boolean;
  hasGoal: boolean;
  eventCount: number;
  onAddEvent: () => void;
  onSetGoal: () => void;
  advisor: LifeAdvisorController;
}

function goalButtonLabel(label: string) {
  if (label === "Set goal" || label === "Edit goal") return "Set goal";
  return "Поставить цель";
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
      : isPremium
        ? (expiresAt ? (ru ? `до ${expiresAt}` : `until ${expiresAt}`) : (ru ? "Подключён" : "Active"))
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
      ? "Не удалось открыть оплату, попробуйте позже."
      : "Could not open payment. Please try again later.",
    status,
    statusTitle,
    unlockLabel: ru ? "Открыть Premium" : "Unlock Premium",
    onUnlock: () => unlockPremium(),
  };
}

export function PremiumButton({ model }: { model: PremiumModel }) {
  const { language } = useLanguage();
  const ru = language === "ru";
  const [infoOpen, setInfoOpen] = useState(false);

  if (!model.isAuthenticated) {
    return <div data-testid="premium-section" className="hidden" />;
  }

  if (model.isPremium) {
    return (
      <span
        className="inline-flex h-6 shrink-0 items-center rounded bg-[#f0b90b] px-2 text-[11px] font-semibold leading-none text-black"
        data-testid="premium-section"
        title={ru ? "Premium подключён" : "Premium active"}
      >
        Premium ✓
      </span>
    );
  }

  return (
    <div data-testid="premium-section" className="shrink-0">
      <button
        type="button"
        onClick={() => setInfoOpen(true)}
        disabled={model.isLoading}
        className="inline-flex h-6 items-center rounded bg-[#f0b90b] px-2 text-[11px] font-semibold leading-none text-black transition hover:bg-[#f8d12f] disabled:opacity-60"
        data-testid="button-unlock-premium"
        aria-label={model.unlockLabel}
        title={model.unlockLabel}
      >
        Premium
      </button>
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent className="max-w-sm w-[92vw] bg-[#0b0e11] border-white/10 text-white" data-testid="dialog-premium-info">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#f0b90b]">
              <Sparkles className="h-4 w-4" />
              Soulgraph Premium
            </DialogTitle>
            <DialogDescription className="text-xs text-[#b8c0cc]">
              {ru ? "Подписка на 30 дней — 500 Telegram Stars." : "30-day subscription — 500 Telegram Stars."}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1.5 text-xs text-[#eaecef]">
            <li>• {ru ? "Глубокий AI-разбор событий и привычек" : "Deep AI analysis of your events and habits"}</li>
            <li>• {ru ? "Персональные советы по движению к цели" : "Personal guidance toward your goal"}</li>
            <li>• {ru ? "Ответы AI-советника на ваши вопросы" : "Direct answers from the AI advisor"}</li>
          </ul>
          {model.hasError ? (
            <p className="rounded-md border border-[#f6465d]/30 bg-[#f6465d]/10 px-2.5 py-2 text-xs text-[#ff8a96]" data-testid="premium-dialog-error">
              {model.errorText}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              className="h-8 rounded-md border border-white/10 px-3 text-xs text-[#eaecef]"
            >
              {ru ? "Закрыть" : "Close"}
            </button>
            <button
              type="button"
              onClick={model.onUnlock}
              disabled={model.isUnlocking}
              className="h-8 rounded-md bg-[#f0b90b] px-3 text-xs font-semibold text-black hover:bg-[#f8d12f] disabled:opacity-60"
              data-testid="button-pay-premium-telegram"
            >
              {model.isUnlocking ? "..." : (ru ? "Оплатить в Telegram" : "Pay in Telegram")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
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
  onAddEvent,
  onSetGoal,
  advisor,
}: AiSubscriptionSectionProps) {
  const { language } = useLanguage();
  const {
    open,
    setOpen,
    advisorResult,
    advisorError,
    isLoadingAdvisor,
    question,
    setQuestion,
    askError,
    askAnswer,
    isAsking,
    runAdvisor,
    askAdvisor,
  } = advisor;
  const hasEvents = eventCount > 0;
  const starterSteps = [t.aiStarter1, t.aiStarter2, t.aiStarter3];
  const aiTitle = language === "ru" ? "Анализ AI" : "AI analysis";
  const loading = isLoadingAdvisor;

  return (
    <section className="border-t border-white/10" data-testid="ai-subscription-section">
      <div data-testid="ai-analysis-panel" className="scroll-mb-40">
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
              <p className="text-[11px] leading-snug text-[#848e9c]">
                {language === "ru"
                  ? "Я скажу прямо, что сейчас не так и что делать дальше. Если модель недоступна, останется локальный разбор по твоим событиям."
                  : "I will tell you straight what is off right now and what to do next. If the model is unavailable, a local review of your events is shown instead."}
              </p>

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
                  {loading ? t.aiLoading : advisorResult ? (language === "ru" ? "Обновить анализ" : "Refresh analysis") : t.aiAnalyze}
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
                  <p className="text-[12px] leading-snug text-[#eaecef]">
                    {hasGoal
                      ? t.aiNoEventsHint
                      : (language === "ru"
                        ? "Добавьте первое событие на график, чтобы AI смог его разобрать."
                        : "Add your first event to the chart so AI can review it.")}
                  </p>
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

              {advisorResult ? <AdvisorAnalysisView language={language} t={t} result={advisorResult} /> : null}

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

function AdvisorAnalysisView({
  language,
  t,
  result,
}: {
  language: string;
  t: ControlPanelText;
  result: LifeAdvisorAnalysisResult;
}) {
  const analysis = result.analysis;
  const ru = language === "ru";
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.03] p-2.5" data-testid="ai-advisor-results">
      {analysis.mistakes ? (
        <p className="text-[12px] leading-relaxed text-[#eaecef]" data-testid="ai-advisor-mistakes">
          {analysis.mistakes}
        </p>
      ) : null}
      {analysis.nextSteps ? (
        <p className="mt-2 text-[12px] leading-relaxed text-[#eaecef]" data-testid="ai-advisor-next-steps">
          {analysis.nextSteps}
        </p>
      ) : null}
      <p className="mt-2 text-[10px] uppercase tracking-wide text-[#848e9c]">
        {analysis.source === "engine+llm" ? t.aiSourceLlm : t.aiSourceEngine}
      </p>
      <span className="sr-only">{ru ? "Что сейчас не так и что делать дальше" : "What is off and what to do next"}</span>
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

