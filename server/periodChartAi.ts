import { createHash } from "crypto";
import type { Request, Response } from "express";
import { buildLifeCandles, type ChartEvent } from "@shared/chartCandles";
import { timeframeWindowSeconds, type Timeframe } from "@shared/chartTime";
import type { NewsEvent as DBNewsEvent } from "@shared/schema";
import {
  normalizeGoalKey,
  scheduleLazyBackfill,
  type ActionGoalDirection,
  type ActionGoalStorageDeps,
} from "./actionGoalAi";

export type PeriodAnalysisLanguage = "ru" | "en";

export interface PeriodChartEvent {
  id: string;
  time: number;
  type: string;
  text: string;
  impactMental: number;
  impactPhysical: number;
  impactMoral: number;
  impactFinancial: number;
  goalDirection?: string | null;
  goalScore?: number | null;
  goalAdvice?: string | null;
  goalEvaluatedFor?: string | null;
}

export interface PeriodChartStats {
  timeframe: Timeframe;
  eventCount: number;
  candleCount: number;
  greenCandles: number;
  redCandles: number;
  netCandleDelta: number;
  maxDrop: number;
  maxRecovery: number;
  currentStreak: number; // positive = consecutive green, negative = consecutive red
  towardCount: number;
  awayCount: number;
  neutralCount: number;
  aiScoredCount: number;
  totalGoalScore: number;
  avgGoalScore: number;
  spheres: {
    mental: number;
    physical: number;
    moral: number;
    financial: number;
  };
  recentAdvices: string[];
}

export interface PeriodChartAnalysisResult {
  analysis: string;
  timeframe: Timeframe;
  source: "ai" | "fallback";
  cached: boolean;
  stats: {
    eventCount: number;
    towardCount: number;
    awayCount: number;
    neutralCount: number;
    aiScoredCount: number;
    netCandleDelta: number;
  };
}

export interface PeriodChartAnalysisOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  now?: number;
  forceRefresh?: boolean;
}

const VALID_TIMEFRAMES = new Set<Timeframe>(["1m", "1D", "1W", "1M", "3M", "1Y", "ALL"]);
const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_TIMEOUT_MS = 15_000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry {
  expiresAt: number;
  result: Omit<PeriodChartAnalysisResult, "cached">;
}

const periodCache = new Map<string, CacheEntry>();

export function clearPeriodAnalysisCache(): void {
  periodCache.clear();
}

export function isValidTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && VALID_TIMEFRAMES.has(value as Timeframe);
}

export function resolveEventDirectionAndScore(
  event: Pick<PeriodChartEvent, "type" | "goalDirection" | "goalScore" | "goalEvaluatedFor">,
  goalKey: string,
): { direction: ActionGoalDirection; score: number; aiScored: boolean } {
  const dir = event.goalDirection;
  const matchesGoal = !event.goalEvaluatedFor || normalizeGoalKey(event.goalEvaluatedFor) === goalKey;

  if (matchesGoal && (dir === "toward" || dir === "away" || dir === "neutral")) {
    const raw = typeof event.goalScore === "number" && Number.isFinite(event.goalScore)
      ? event.goalScore
      : dir === "toward" ? 2 : dir === "away" ? -2 : 0;
    return { direction: dir, score: raw, aiScored: true };
  }

  // Simple sign-based fallback for unscored events
  const isNegative = event.type === "negative";
  return {
    direction: isNegative ? "away" : "toward",
    score: isNegative ? -2 : 2,
    aiScored: false,
  };
}

export function filterEventsForTimeframe<T extends { time: number }>(
  events: readonly T[],
  timeframe: Timeframe,
): T[] {
  if (events.length === 0) return [];
  const sorted = [...events].sort((a, b) => a.time - b.time);
  const windowSec = timeframeWindowSeconds(timeframe);
  if (windowSec === null) return sorted;
  const latest = sorted[sorted.length - 1].time;
  const start = latest - windowSec;
  return sorted.filter((event) => event.time >= start);
}

export function buildPeriodChartStats(
  events: readonly PeriodChartEvent[],
  timeframe: Timeframe,
  goal: string,
): PeriodChartStats {
  const goalKey = normalizeGoalKey(goal);
  const periodEvents = filterEventsForTimeframe(events, timeframe);

  const chartEvents: ChartEvent[] = periodEvents.map((event) => ({
    id: event.id,
    time: event.time,
    type: event.type === "negative" ? "negative" : "positive",
    text: event.text,
    impact: {
      mental: event.impactMental,
      physical: event.impactPhysical,
      moral: event.impactMoral,
      financial: event.impactFinancial,
    },
  }));

  const series = buildLifeCandles({
    points: [],
    events: chartEvents,
    weights: { mental: 25, physical: 25, moral: 25, financial: 25 },
    timeframe,
  });
  const candles = series.candles;

  let greenCandles = 0;
  let redCandles = 0;
  let maxDrop = 0;
  let maxRecovery = 0;
  let currentStreak = 0;

  for (const candle of candles) {
    const delta = candle.close - candle.open;
    const isGreen = candle.impactTotal !== 0 ? candle.impactTotal > 0 : delta >= 0;
    if (isGreen) {
      greenCandles += 1;
      currentStreak = currentStreak >= 0 ? currentStreak + 1 : 1;
      if (delta > maxRecovery) maxRecovery = delta;
    } else {
      redCandles += 1;
      currentStreak = currentStreak <= 0 ? currentStreak - 1 : -1;
      if (delta < maxDrop) maxDrop = delta;
    }
  }

  const netCandleDelta = candles.length > 0
    ? Math.round((candles[candles.length - 1].close - candles[0].open) * 10) / 10
    : 0;

  let towardCount = 0;
  let awayCount = 0;
  let neutralCount = 0;
  let aiScoredCount = 0;
  let totalGoalScore = 0;

  const spheres = { mental: 0, physical: 0, moral: 0, financial: 0 };
  const recentAdvices: string[] = [];

  for (const event of periodEvents) {
    const resolved = resolveEventDirectionAndScore(event, goalKey);
    if (resolved.direction === "toward") towardCount += 1;
    else if (resolved.direction === "away") awayCount += 1;
    else neutralCount += 1;

    if (resolved.aiScored) aiScoredCount += 1;
    totalGoalScore += resolved.score;

    spheres.mental += event.impactMental;
    spheres.physical += event.impactPhysical;
    spheres.moral += event.impactMoral;
    spheres.financial += event.impactFinancial;

    if (
      event.goalAdvice &&
      event.goalAdvice.trim() &&
      (!event.goalEvaluatedFor || normalizeGoalKey(event.goalEvaluatedFor) === goalKey)
    ) {
      recentAdvices.push(event.goalAdvice.trim());
    }
  }

  const avgGoalScore = periodEvents.length > 0
    ? Math.round((totalGoalScore / periodEvents.length) * 10) / 10
    : 0;

  return {
    timeframe,
    eventCount: periodEvents.length,
    candleCount: candles.length,
    greenCandles,
    redCandles,
    netCandleDelta,
    maxDrop: Math.round(maxDrop * 10) / 10,
    maxRecovery: Math.round(maxRecovery * 10) / 10,
    currentStreak,
    towardCount,
    awayCount,
    neutralCount,
    aiScoredCount,
    totalGoalScore,
    avgGoalScore,
    spheres,
    recentAdvices: recentAdvices.slice(-5),
  };
}

function timeframeLabel(timeframe: Timeframe, language: PeriodAnalysisLanguage): string {
  const ru: Record<Timeframe, string> = {
    "1m": "последний час",
    "1D": "последний день",
    "1W": "последнюю неделю",
    "1M": "последний месяц",
    "3M": "последние 3 месяца",
    "1Y": "последний год",
    ALL: "весь путь",
  };
  const en: Record<Timeframe, string> = {
    "1m": "the last hour",
    "1D": "the last day",
    "1W": "the last week",
    "1M": "the last month",
    "3M": "the last 3 months",
    "1Y": "the last year",
    ALL: "the whole journey",
  };
  return (language === "en" ? en : ru)[timeframe];
}

function weakestSphereName(spheres: PeriodChartStats["spheres"], language: PeriodAnalysisLanguage): string | null {
  const entries = Object.entries(spheres) as Array<[keyof PeriodChartStats["spheres"], number]>;
  const sorted = entries.sort((a, b) => a[1] - b[1]);
  if (sorted[0][1] >= 0) return null;
  const ru = { mental: "фокус и голову", physical: "тело и энергию", moral: "внутреннее состояние", financial: "финансы" };
  const en = { mental: "focus and clarity", physical: "body and energy", moral: "inner stability", financial: "finances" };
  return (language === "en" ? en : ru)[sorted[0][0]];
}

export function buildFallbackPeriodAnalysis(
  goal: string,
  stats: PeriodChartStats,
  language: PeriodAnalysisLanguage,
): string {
  const period = timeframeLabel(stats.timeframe, language);
  const weak = weakestSphereName(stats.spheres, language);

  if (stats.eventCount === 0) {
    return language === "en"
      ? `There is no chart movement for ${period} yet. Make one concrete move toward your goal today so the curve starts showing a real direction.`
      : `За ${period} график пока пустой. Сделай сегодня один конкретный шаг по цели, чтобы кривая показала живое движение.`;
  }

  const ratio = stats.towardCount + stats.awayCount > 0
    ? stats.towardCount / (stats.towardCount + stats.awayCount)
    : 0.5;

  if (language === "en") {
    const trend = stats.netCandleDelta > 0 && ratio >= 0.6
      ? `Over ${period}, the curve is climbing toward your goal, though swings still test your pace.`
      : stats.netCandleDelta < 0 || ratio < 0.45
        ? `Over ${period}, the curve has been losing ground and pulling you away from "${goal}".`
        : `Over ${period}, the chart is moving sideways — forward steps are being offset by setbacks.`;

    const drag = weak
      ? `The biggest drag right now is in ${weak}: that is where momentum leaks out.`
      : stats.awayCount > 0
        ? `The main issue is inconsistency: setbacks are canceling out the progress you build.`
        : `There are no sharp drops right now, but pace alone won't finish the goal without a harder push.`;

    const next = stats.awayCount > 0
      ? `Lock down the main leak first and pair it with one focused, concrete deliverable toward your goal in the next session.`
      : `Use this steady stretch to ship the hardest unfinished piece of the goal instead of coasting on easy wins.`;

    return `${trend} ${drag} ${next}`;
  }

  const trend = stats.netCandleDelta > 0 && ratio >= 0.6
    ? `За ${period} график идёт вверх к твоей цели — движение есть, но темп ещё нужно удерживать.`
    : stats.netCandleDelta < 0 || ratio < 0.45
      ? `За ${period} график просел: откаты сейчас перевешивают и тянут тебя в сторону от цели.`
      : `За ${period} график топчется на месте — полезные шаги гасятся просадками, и устойчивого роста пока нет.`;

  const drag = weak
    ? `Сильнее всего тебя сейчас тянет назад ${weak}: именно оттуда уходят силы и концентрация.`
    : stats.awayCount > 0
      ? `Главная проблема сейчас — срывы ритма: ты набираешь ход, а потом сам же отдаёшь накопленный запас.`
      : `Резких провалов за этот отрезок нет, но важно не зависнуть в комфортном темпе без главного результата.`;

  const next = stats.awayCount > 0
    ? `Сначала закрой главный источник просадки и сразу сделай один конкретный рабочий шаг, который заметно сдвинет цель вперёд.`
    : `Пока график держится ровно, возьмись за самый важный незакрытый кусок цели и доведи его до ощутимого результата.`;

  return `${trend} ${drag} ${next}`;
}

function buildCacheKey(
  userId: string,
  goalKey: string,
  timeframe: Timeframe,
  language: PeriodAnalysisLanguage,
  periodEvents: readonly PeriodChartEvent[],
): string {
  const sig = periodEvents
    .map((e) => `${e.id}:${e.time}:${e.type}:${e.goalDirection ?? ""}:${e.goalScore ?? ""}`)
    .join("|");
  const hash = createHash("sha256")
    .update(`${userId}|${goalKey}|${timeframe}|${language}|${sig}`)
    .digest("hex")
    .slice(0, 24);
  return hash;
}

function extractJsonObject(raw: string): string {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return raw;
  return raw.slice(start, end + 1);
}

async function callPeriodChartAi(
  goal: string,
  stats: PeriodChartStats,
  periodEvents: readonly PeriodChartEvent[],
  language: PeriodAnalysisLanguage,
  options?: PeriodChartAnalysisOptions,
): Promise<string | null> {
  const apiKey = (options?.apiKey ?? process.env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;

  const baseUrl = (options?.baseUrl ?? process.env.OPENAI_BASE_URL ?? DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  const model = (options?.model ?? process.env.OPENAI_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const period = timeframeLabel(stats.timeframe, language);
  const system = language === "en"
    ? [
        "You are a sharp, human life & goal analyst reading a Soulgraph chart for a specific period.",
        "Return ONLY valid JSON: {\"analysis\":\"one cohesive human-sounding text block\"}.",
        "Write directly to 'you' like a live mentor who actually looked at the chart.",
        "Cover in one natural flow: (1) where the chart is heading over this period and why (trend, drops, recoveries, streaks, balance of toward vs away), (2) what you are doing wrong / what is pulling you back, and (3) what concrete next step to take for the goal.",
        "STRICT RULES:",
        "- NEVER quote, list, or repeat the user's event titles or raw journal entries.",
        "- NO robotic headings, bullet lists, or template phrases like 'Moves toward:', 'Moves away:', 'Goal course positive: 4.0'.",
        "- Reason about indirect effects too (e.g., physical energy feeding mental focus, or setbacks draining discipline).",
        "- Keep it concise and punchy: 3-6 sentences, 300-650 characters.",
      ].join("\n")
    : [
        "Ты — живой, прямой аналитик графика жизни и цели в Soulgraph.",
        "Верни ТОЛЬКО валидный JSON: {\"analysis\":\"один связный живой текст\"}.",
        "Обращайся на «ты», как умный человек, который реально посмотрел на график за этот период.",
        "В одном цельном блоке скажи прямо: (1) куда сейчас идёт график за этот период и почему (тренд свечей, просадки, восстановления, серии, баланс шагов к цели и откатов), (2) что именно ты делаешь не так и что тянет назад, (3) что конкретно делать дальше по цели.",
        "СТРОГИЕ ПРАВИЛА:",
        "- НИКОГДА не цитируй, не перечисляй и не повторяй названия событий, записи пользователя или технические подсчёты свечей.",
        "- Пиши живым, грамотным русским языком, без канцелярита и корявых оборотов вроде «один зелёный и один красный свечи».",
        "- Никаких шаблонных заголовков, списков, «ПРИБЛИЖАЕТ:», «ОТДАЛЯЕТ:», «Курс по цели положительный: 4.0».",
        "- Учитывай косвенные связи (восстановление тела и сна даёт силы на работу над целью, а просадки в состоянии бьют по фокусу и результату).",
        "- Пиши ёмко и по делу: 3-5 предложений, 300-650 символов.",
      ].join("\n");

  const goalKey = normalizeGoalKey(goal);
  // Provide compact internal context so AI understands the real dynamics,
  // while the system prompt forbids quoting or listing event titles.
  const userPayload = {
    goal: goalKey,
    period,
    chartMetrics: {
      eventCount: stats.eventCount,
      candleCount: stats.candleCount,
      greenCandles: stats.greenCandles,
      redCandles: stats.redCandles,
      netCandleDelta: stats.netCandleDelta,
      maxDrop: stats.maxDrop,
      maxRecovery: stats.maxRecovery,
      currentStreak: stats.currentStreak,
      towardCount: stats.towardCount,
      awayCount: stats.awayCount,
      neutralCount: stats.neutralCount,
      totalGoalScore: stats.totalGoalScore,
      avgGoalScore: stats.avgGoalScore,
      spheres: stats.spheres,
    },
    actionEvaluations: periodEvents.slice(-25).map((e) => {
      const resolved = resolveEventDirectionAndScore(e, goalKey);
      const spheres = [
        ["mental", e.impactMental],
        ["physical", e.impactPhysical],
        ["moral", e.impactMoral],
        ["financial", e.impactFinancial],
      ] as const;
      const dominantSphere = [...spheres].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0][0];
      return {
        direction: resolved.direction,
        score: resolved.score,
        dominantSphere,
        adviceHint: e.goalAdvice || undefined,
      };
    }),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.45,
        max_tokens: 420,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) return null;
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) return null;

    const parsed = JSON.parse(extractJsonObject(content)) as { analysis?: unknown };
    const text = typeof parsed.analysis === "string"
      ? parsed.analysis.replace(/\s+/g, " ").trim().slice(0, 1200)
      : "";
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function runPeriodChartAnalysis(input: {
  userId: string;
  goal: string | null;
  events: PeriodChartEvent[];
  timeframe: Timeframe;
  language?: PeriodAnalysisLanguage;
  storageDeps?: ActionGoalStorageDeps;
  options?: PeriodChartAnalysisOptions;
}): Promise<PeriodChartAnalysisResult> {
  const language: PeriodAnalysisLanguage = input.language === "en" ? "en" : "ru";
  const goalKey = normalizeGoalKey(input.goal);
  const periodEvents = filterEventsForTimeframe(input.events, input.timeframe);
  const stats = buildPeriodChartStats(input.events, input.timeframe, goalKey);
  const compactStats = {
    eventCount: stats.eventCount,
    towardCount: stats.towardCount,
    awayCount: stats.awayCount,
    neutralCount: stats.neutralCount,
    aiScoredCount: stats.aiScoredCount,
    netCandleDelta: stats.netCandleDelta,
  };

  if (!goalKey) {
    return {
      analysis: language === "en"
        ? "Set your main goal first so I can read where the chart is taking you."
        : "Сначала задай главную цель — тогда я смогу честно разобрать, куда ведёт график.",
      timeframe: input.timeframe,
      source: "fallback",
      cached: false,
      stats: compactStats,
    };
  }

  // Trigger non-blocking lazy backfill for up to 3 unscored events in this period
  if (input.storageDeps && periodEvents.length > 0) {
    scheduleLazyBackfill(
      input.storageDeps,
      input.userId,
      goalKey,
      periodEvents as Array<
        Pick<
          DBNewsEvent,
          | "id"
          | "time"
          | "type"
          | "text"
          | "impactMental"
          | "impactPhysical"
          | "impactMoral"
          | "impactFinancial"
          | "goalDirection"
          | "goalEvaluatedFor"
        >
      >,
      3,
    );
  }

  if (stats.eventCount === 0) {
    return {
      analysis: buildFallbackPeriodAnalysis(goalKey, stats, language),
      timeframe: input.timeframe,
      source: "fallback",
      cached: false,
      stats: compactStats,
    };
  }

  const now = input.options?.now ?? Date.now();
  const cacheKey = buildCacheKey(input.userId, goalKey, input.timeframe, language, periodEvents);
  if (!input.options?.forceRefresh) {
    const existing = periodCache.get(cacheKey);
    if (existing && existing.expiresAt > now) {
      return { ...existing.result, cached: true };
    }
  }

  const aiText = await callPeriodChartAi(goalKey, stats, periodEvents, language, input.options);
  const result: Omit<PeriodChartAnalysisResult, "cached"> = aiText
    ? {
        analysis: aiText,
        timeframe: input.timeframe,
        source: "ai",
        stats: compactStats,
      }
    : {
        analysis: buildFallbackPeriodAnalysis(goalKey, stats, language),
        timeframe: input.timeframe,
        source: "fallback",
        stats: compactStats,
      };

  // Cache only real AI results for the full TTL (fallback cached briefly for 60s so AI recovery is fast)
  if (periodCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = periodCache.keys().next().value;
    if (firstKey) periodCache.delete(firstKey);
  }
  periodCache.set(cacheKey, {
    expiresAt: now + (aiText ? CACHE_TTL_MS : 60_000),
    result,
  });

  return { ...result, cached: false };
}

export function createPeriodChartAnalysisHandler(deps: {
  loadContext: (userId: string) => Promise<{ goal: string | null; events: PeriodChartEvent[] }>;
  storageDeps?: ActionGoalStorageDeps;
}) {
  return async (req: Request, res: Response) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const rawTimeframe = req.body?.timeframe ?? "1D";
      if (!isValidTimeframe(rawTimeframe)) {
        return res.status(400).json({ message: "Invalid timeframe" });
      }

      const language: PeriodAnalysisLanguage = req.body?.language === "en" ? "en" : "ru";
      const forceRefresh = req.body?.forceRefresh === true;
      const context = await deps.loadContext(userId);

      const result = await runPeriodChartAnalysis({
        userId,
        goal: context.goal,
        events: context.events,
        timeframe: rawTimeframe,
        language,
        storageDeps: deps.storageDeps,
        options: { forceRefresh },
      });

      return res.status(200).json(result);
    } catch (error) {
      console.error("Period chart analysis error:", error instanceof Error ? error.message : "unknown");
      return res.status(500).json({ message: "Failed to analyze period chart" });
    }
  };
}
