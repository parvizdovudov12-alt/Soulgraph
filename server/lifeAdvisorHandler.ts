import type { Request, Response } from "express";
import { analyzeLifeGraph, askAdvisor, type AdvisorOptions, type AnalysisResult, type AskResult } from "./ai-advisor";
import {
  hintQuestionForEngine,
  isAdvisorDate,
  localToday,
  mapSoulgraphToAdvisorInput,
  type SoulgraphAdvisorEvent,
  type SoulgraphAdvisorProfile,
  type SoulgraphAdvisorTask,
} from "./soulgraphAdvisorAdapter";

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
  const advisorInput = mapSoulgraphToAdvisorInput({
    today: readToday(input.today, timezoneOffsetMinutes),
    timezoneOffsetMinutes,
    events: input.context.events,
    tasks: input.context.tasks,
    profile: input.context.profile,
  });

  try {
    const result: AnalysisResult = await analyzeLifeGraph(advisorInput, input.options ?? advisorOptions());
    return {
      status: 200,
      body: {
        analysis: result.analysis,
        snapshot: {
          today: result.snapshot.today,
          actionCount: result.snapshot.actionCount,
          dayCount: result.snapshot.dayCount,
          avgEnergy: result.snapshot.avgEnergy,
          streak: result.snapshot.streak,
        },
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
  const advisorInput = mapSoulgraphToAdvisorInput({
    today: readToday(input.today, timezoneOffsetMinutes),
    timezoneOffsetMinutes,
    events: input.context.events,
    tasks: input.context.tasks,
    profile: input.context.profile,
    question: hintQuestionForEngine(question),
  });

  try {
    const result: AskResult = await askAdvisor(advisorInput, input.options ?? advisorOptions());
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
