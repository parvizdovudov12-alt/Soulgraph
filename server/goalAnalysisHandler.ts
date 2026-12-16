import type { Request, Response } from "express";
import {
  AiNotConfiguredError,
  AiRateLimitError,
  analyzeGoalWithAi,
  buildGoalAnalysisCacheKey,
  consumeGoalAnalysisQuota,
  isGoalAiConfigured,
  normalizeGoalText,
  readCachedGoalAnalysis,
  rememberGoalAnalysis,
  selectEventsForAnalysis,
  type GoalAiLanguage,
  type StoredGoalEvent,
} from "./goalAi";

export interface GoalAnalysisContext {
  hasPremium: boolean;
  goal: string | null;
  events: StoredGoalEvent[];
}

export interface GoalAnalysisHttpResult {
  status: number;
  body: Record<string, unknown>;
  retryAfterSeconds?: number;
}

const allowedLanguages = new Set<GoalAiLanguage>(["ru", "en"]);

function readLanguage(value: unknown): GoalAiLanguage {
  return value === "en" ? "en" : "ru";
}

export async function runGoalAnalysis(input: {
  userId?: string;
  language?: unknown;
  context?: GoalAnalysisContext;
  now?: number;
  fetchImpl?: typeof fetch;
}): Promise<GoalAnalysisHttpResult> {
  if (!input.userId) {
    return { status: 401, body: { message: "Not authenticated" } };
  }

  if (!isGoalAiConfigured()) {
    return { status: 503, body: { code: "ai_not_configured", message: "AI not configured" } };
  }

  if (input.language !== undefined && !allowedLanguages.has(input.language as GoalAiLanguage)) {
    return { status: 400, body: { code: "invalid_language", message: "Invalid language" } };
  }

  const context = input.context;
  if (!context) {
    return { status: 500, body: { code: "ai_failed", message: "AI analysis failed" } };
  }

  if (!context.hasPremium) {
    return {
      status: 402,
      body: { code: "premium_required", message: "Premium is required for AI goal analysis" },
    };
  }

  const goal = normalizeGoalText(context.goal ?? "");
  if (!goal) {
    return { status: 400, body: { code: "goal_required", message: "Goal is required" } };
  }

  const events = selectEventsForAnalysis(context.events);
  if (events.length === 0) {
    return { status: 400, body: { code: "events_required", message: "No events to analyze" } };
  }

  const language = readLanguage(input.language);
  const payload = { goal, language, events };
  const cacheKey = buildGoalAnalysisCacheKey(input.userId, payload);
  const now = input.now ?? Date.now();
  const cached = readCachedGoalAnalysis(cacheKey, now);
  if (cached) {
    return { status: 200, body: { ...cached, cached: true } };
  }

  try {
    consumeGoalAnalysisQuota(input.userId, now);
  } catch (error) {
    if (error instanceof AiRateLimitError) {
      return {
        status: 429,
        retryAfterSeconds: error.retryAfterSeconds,
        body: {
          code: "ai_rate_limited",
          message: "Too many AI analysis requests. Please wait and try again.",
          retryAfterSeconds: error.retryAfterSeconds,
        },
      };
    }
    throw error;
  }

  try {
    const analysis = await analyzeGoalWithAi(payload, { fetchImpl: input.fetchImpl });
    rememberGoalAnalysis(cacheKey, analysis, now);
    return { status: 200, body: { ...analysis, cached: false } };
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return { status: 503, body: { code: "ai_not_configured", message: "AI not configured" } };
    }

    console.error("AI goal analysis error:", error instanceof Error ? error.name : "unknown");
    return { status: 502, body: { code: "ai_failed", message: "AI analysis failed" } };
  }
}

export function createGoalAnalysisHandler(deps: {
  loadUserGoalContext: (userId: string) => Promise<GoalAnalysisContext>;
}) {
  return async (req: Request, res: Response) => {
    try {
      const userId = req.session?.userId;
      const context = userId ? await deps.loadUserGoalContext(userId) : undefined;
      const result = await runGoalAnalysis({
        userId,
        language: req.body?.language,
        context,
      });

      if (result.retryAfterSeconds) {
        res.setHeader("Retry-After", String(result.retryAfterSeconds));
      }

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error("AI goal analysis error:", error instanceof Error ? error.name : "unknown");
      res.status(500).json({ code: "ai_failed", message: "AI analysis failed" });
    }
  };
}
