import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Timeframe } from "@shared/chartTime";
import type { NewsEvent } from "@/components/LifeChart";
import { resolveGoalEventScore } from "@/lib/goalCoach";

export interface PeriodGoalAiResponse {
  analysis: string;
  timeframe: Timeframe;
  source: "ai" | "fallback";
  cached?: boolean;
}

export interface PeriodGoalAnalysisController {
  analysis: string | null;
  source: "ai" | "fallback" | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
}

function buildLocalFallback(
  goal: string,
  events: NewsEvent[],
  timeframe: Timeframe,
  language: "ru" | "en",
): string {
  const ruPeriod: Record<Timeframe, string> = {
    "1m": "последний час",
    "1D": "последний день",
    "1W": "последнюю неделю",
    "1M": "последний месяц",
    "3M": "последние 3 месяца",
    "1Y": "последний год",
    ALL: "весь путь",
  };
  const enPeriod: Record<Timeframe, string> = {
    "1m": "the last hour",
    "1D": "the last day",
    "1W": "the last week",
    "1M": "the last month",
    "3M": "the last 3 months",
    "1Y": "the last year",
    ALL: "the whole journey",
  };
  const period = (language === "en" ? enPeriod : ruPeriod)[timeframe];

  if (events.length === 0) {
    return language === "en"
      ? `There is no chart movement for ${period} yet. Make one concrete step toward your goal so the curve has something real to read.`
      : `За ${period} график пока пустой. Сделай один конкретный шаг по цели, чтобы на графике появилось живое движение.`;
  }

  let toward = 0;
  let away = 0;
  for (const event of events) {
    const { direction } = resolveGoalEventScore(event, goal);
    if (direction === "toward") toward += 1;
    else if (direction === "away") away += 1;
  }

  if (language === "en") {
    if (away > toward) {
      return `Over ${period}, setbacks outweigh forward steps and the curve is slipping away from your goal. Close the main source of drift first, then ship one concrete move that directly advances the goal.`;
    }
    if (toward > away) {
      return `Over ${period}, the curve leans toward your goal, though swings still test your rhythm. Protect your focus from unnecessary drops and push the most important unfinished piece forward next.`;
    }
    return `Over ${period}, the chart is moving sideways: progress and setbacks are canceling each other out. Cut one repeating leak and lock in a single focused block toward your goal.`;
  }

  if (away > toward) {
    return `За ${period} откаты перевешивают и график проседает в сторону от цели. Сначала закрой главный источник срыва ритма, а сразу после сделай один конкретный рабочий шаг по цели.`;
  }
  if (toward > away) {
    return `За ${period} кривая тянется к цели, но темп ещё нужно удерживать. Не отдавай накопленный запас на откатах и возьмись следующим шагом за самый важный незакрытый кусок цели.`;
  }
  return `За ${period} график топчется на месте: шаги вперёд гасятся просадками. Убери главный источник потери фокуса и сделай один сильный, завершённый шаг по цели.`;
}

export function usePeriodGoalAnalysis(input: {
  enabled: boolean;
  isAuthenticated: boolean;
  goal: string;
  timeframe: Timeframe;
  language: "ru" | "en";
  periodEvents: NewsEvent[];
}): PeriodGoalAnalysisController {
  const { enabled, isAuthenticated, goal, timeframe, language, periodEvents } = input;
  const trimmedGoal = goal.trim();

  const signature = useMemo(() => {
    const latest = periodEvents.length > 0 ? periodEvents[periodEvents.length - 1] : null;
    const scoredCount = periodEvents.filter((e) => Boolean(e.goalDirection)).length;
    return `${trimmedGoal}|${timeframe}|${language}|${periodEvents.length}|${latest?.id ?? ""}|${latest?.time ?? ""}|${scoredCount}`;
  }, [trimmedGoal, timeframe, language, periodEvents]);

  const cacheRef = useRef<Map<string, PeriodGoalAiResponse>>(new Map());
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [source, setSource] = useState<"ai" | "fallback" | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const runFetch = useCallback(
    async (forceRefresh: boolean) => {
      if (!trimmedGoal) {
        setAnalysis(null);
        setSource(null);
        setIsLoading(false);
        setError(null);
        return;
      }

      if (!forceRefresh) {
        const cached = cacheRef.current.get(signature);
        if (cached) {
          setAnalysis(cached.analysis);
          setSource(cached.source);
          setIsLoading(false);
          setError(null);
          return;
        }
      }

      if (!isAuthenticated) {
        const localText = buildLocalFallback(trimmedGoal, periodEvents, timeframe, language);
        const fallback: PeriodGoalAiResponse = { analysis: localText, timeframe, source: "fallback" };
        cacheRef.current.set(signature, fallback);
        setAnalysis(localText);
        setSource("fallback");
        setIsLoading(false);
        setError(null);
        return;
      }

      const currentId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/goal-analysis/period", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ timeframe, language, forceRefresh }),
        });

        if (currentId !== requestIdRef.current) return;

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = (await response.json()) as PeriodGoalAiResponse;
        if (typeof data?.analysis === "string" && data.analysis.trim()) {
          cacheRef.current.set(signature, data);
          setAnalysis(data.analysis.trim());
          setSource(data.source === "ai" ? "ai" : "fallback");
        } else {
          throw new Error("Empty analysis");
        }
      } catch {
        if (currentId !== requestIdRef.current) return;
        const localText = buildLocalFallback(trimmedGoal, periodEvents, timeframe, language);
        setAnalysis(localText);
        setSource("fallback");
        setError(null);
      } finally {
        if (currentId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [trimmedGoal, signature, isAuthenticated, periodEvents, timeframe, language],
  );

  useEffect(() => {
    if (!enabled) return;
    void runFetch(false);
  }, [enabled, runFetch]);

  const refresh = useCallback(() => {
    void runFetch(true);
  }, [runFetch]);

  return {
    analysis,
    source,
    isLoading,
    error,
    refresh,
  };
}
