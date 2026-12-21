import type { Request, Response } from "express";
import type { AdvisorOptions } from "./ai-advisor";
import {
  isAdvisorDate,
  localToday,
  type SoulgraphAdvisorEvent,
  type SoulgraphAdvisorProfile,
  type SoulgraphAdvisorTask,
} from "./soulgraphAdvisorAdapter";
import {
  analyzeSoulgraphLife,
  askSoulgraphAdvisor,
  readAnalysisLanguage,
  type SoulgraphAnalysisResult,
  type SoulgraphAskResult,
} from "./soulgraphLifeAnalysis";

export interface LifeAdvisorContext {
  events: SoulgraphAdvisorEvent[];
  tasks: SoulgraphAdvisorTask[];
  profile: SoulgraphAdvisorProfile | null;
}

export interface LifeAdvisorHttpResult {
  status: number;
  body: Record<string, unknown>;
}

const MAX_QUESTION = 400;

function readOffset(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < -14 * 60 || value > 14 * 60) return undefined;
  return Math.round(value);
}

function readToday(value: unknown, offset?: number): string {
  return isAdvisorDate(value) ? value : localToday(new Date(), offset);
}

function advisorOptions(): AdvisorOptions {
  return { enableLlm: true };
}

export async function runLifeAdvisorAnalysis(input: {
  userId?: string;
  today?: unknown;
  timezoneOffsetMinutes?: unknown;
  language?: unknown;
  context?: LifeAdvisorContext;
  options?: AdvisorOptions;
}): Promise<LifeAdvisorHttpResult> {
  if (!input.userId) {
    return { status: 401, body: { message: "Not authenticated" } };
  }

  if (!input.context) {
    return { status: 500, body: { code: "advisor_failed", message: "Advisor analysis failed" } };
  }

  const timezoneOffsetMinutes = readOffset(input.timezoneOffsetMinutes);

  try {
    const result: SoulgraphAnalysisResult = await analyzeSoulgraphLife({
      today: readToday(input.today, timezoneOffsetMinutes),
      timezoneOffsetMinutes,
      language: readAnalysisLanguage(input.language),
      events: input.context.events,
      tasks: input.context.tasks,
      profile: input.context.profile,
    }, input.options ?? advisorOptions());

    return {
      status: 200,
      body: {
        analysis: result.analysis,
        snapshot: result.snapshot,
        enhanced: result.enhanced,
        source: result.analysis.source,
      },
    };
  } catch (error) {
    console.error("Life advisor analysis error:", error instanceof Error ? error.name : "unknown");
    return { status: 500, body: { code: "advisor_failed", message: "Advisor analysis failed" } };
  }
}

export async function runLifeAdvisorAsk(input: {
  userId?: string;
  today?: unknown;
  timezoneOffsetMinutes?: unknown;
  language?: unknown;
  question?: unknown;
  context?: LifeAdvisorContext;
  options?: AdvisorOptions;
}): Promise<LifeAdvisorHttpResult> {
  if (!input.userId) {
    return { status: 401, body: { message: "Not authenticated" } };
  }

  const question = typeof input.question === "string" ? input.question.trim() : "";
  if (!question) {
    return { status: 400, body: { code: "question_required", message: "Question is required" } };
  }
  if (question.length > MAX_QUESTION) {
    return { status: 400, body: { code: "question_too_long", message: "Question is too long" } };
  }

  if (!input.context) {
    return { status: 500, body: { code: "advisor_failed", message: "Advisor analysis failed" } };
  }

  const timezoneOffsetMinutes = readOffset(input.timezoneOffsetMinutes);

  try {
    const result: SoulgraphAskResult = await askSoulgraphAdvisor({
      today: readToday(input.today, timezoneOffsetMinutes),
      timezoneOffsetMinutes,
      language: readAnalysisLanguage(input.language),
      events: input.context.events,
      tasks: input.context.tasks,
      profile: input.context.profile,
      question,
    }, input.options ?? advisorOptions());
    return {
      status: 200,
      body: {
        reply: result.reply,
        enhanced: result.enhanced,
        source: result.reply.source,
      },
    };
  } catch (error) {
    console.error("Life advisor ask error:", error instanceof Error ? error.name : "unknown");
    return { status: 500, body: { code: "advisor_failed", message: "Advisor analysis failed" } };
  }
}

export function createLifeAdvisorHandlers(deps: {
  loadUserAdvisorContext: (userId: string) => Promise<LifeAdvisorContext>;
}) {
  const analyze = async (req: Request, res: Response) => {
    try {
      const userId = req.session?.userId;
      const context = userId ? await deps.loadUserAdvisorContext(userId) : undefined;
      const result = await runLifeAdvisorAnalysis({
        userId,
        today: req.body?.today,
        timezoneOffsetMinutes: req.body?.timezoneOffsetMinutes,
        language: req.body?.language,
        context,
      });
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Life advisor analysis error:", error instanceof Error ? error.name : "unknown");
      res.status(500).json({ code: "advisor_failed", message: "Advisor analysis failed" });
    }
  };

  const ask = async (req: Request, res: Response) => {
    try {
      const userId = req.session?.userId;
      const context = userId ? await deps.loadUserAdvisorContext(userId) : undefined;
      const result = await runLifeAdvisorAsk({
        userId,
        today: req.body?.today,
        timezoneOffsetMinutes: req.body?.timezoneOffsetMinutes,
        language: req.body?.language,
        question: req.body?.question,
        context,
      });
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Life advisor ask error:", error instanceof Error ? error.name : "unknown");
      res.status(500).json({ code: "advisor_failed", message: "Advisor analysis failed" });
    }
  };

  return { analyze, ask };
}
