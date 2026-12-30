import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import { getLocalDayKey } from "@/lib/localDashboardState";
import { useLanguage } from "@/lib/i18n";
import type { LifeAdvisorAnalysisResult, LifeAdvisorAskResult } from "@/components/control-panel/types";

function advisorClock(language: "ru" | "en") {
  return {
    today: getLocalDayKey(),
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    language,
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

function revealAdvisorPanel() {
  window.requestAnimationFrame(() => {
    const el = document.querySelector('[data-testid="ai-analysis-panel"]');
    if (!el) return;
    el.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  });
}

export function useLifeAdvisor(isAuthenticated: boolean) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [advisorResult, setAdvisorResult] = useState<LifeAdvisorAnalysisResult | null>(null);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const [isLoadingAdvisor, setIsLoadingAdvisor] = useState(false);
  const [question, setQuestion] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const needAuth = language === "ru"
    ? "Войдите, чтобы советник разобрал ваш сохранённый журнал."
    : "Sign in so the advisor can review your saved journal.";
  const askEmpty = language === "ru" ? "Напишите вопрос." : "Write a question.";

  const runAdvisor = async () => {
    if (!isAuthenticated) {
      setAdvisorError(needAuth);
      return;
    }

    setIsLoadingAdvisor(true);
    setAdvisorError(null);
    try {
      const response = await apiRequest("POST", "/api/life-advisor/analyze", advisorClock(language));
      const result = await response.json() as LifeAdvisorAnalysisResult;
      setAdvisorResult(result);
    } catch (error) {
      setAdvisorResult(null);
      setAdvisorError(describeAdvisorError(error instanceof Error ? error : new Error("advisor failed"), language));
    } finally {
      setIsLoadingAdvisor(false);
    }
  };

  const openAndRun = async () => {
    setOpen(true);
    revealAdvisorPanel();
    await runAdvisor();
    revealAdvisorPanel();
  };

  const askAdvisor = async () => {
    const trimmed = question.trim();
    if (!trimmed) {
      setAskError(askEmpty);
      return;
    }
    if (!isAuthenticated) {
      setAskError(needAuth);
      return;
    }

    setIsAsking(true);
    setAskError(null);
    try {
      const response = await apiRequest("POST", "/api/life-advisor/ask", {
        ...advisorClock(language),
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

  return {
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
    openAndRun,
    askAdvisor,
  };
}

export type LifeAdvisorController = ReturnType<typeof useLifeAdvisor>;
