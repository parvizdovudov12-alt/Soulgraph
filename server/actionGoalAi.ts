import type { NewsEvent as DBNewsEvent } from "@shared/schema";

export type ActionGoalDirection = "toward" | "away" | "neutral";
export type ActionGoalLanguage = "ru" | "en";

export interface ActionGoalEvaluation {
  direction: ActionGoalDirection;
  score: number;
  advice: string;
  evaluatedFor: string;
}

export interface ActionGoalInput {
  goal: string;
  actionText: string;
  userType: "positive" | "negative";
  impact: {
    mental: number;
    physical: number;
    moral: number;
    financial: number;
  };
  language?: ActionGoalLanguage;
}

export interface ActionGoalAiOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_SCORE = 10;

export function normalizeGoalKey(goal: string | null | undefined): string {
  return (goal ?? "").replace(/\s+/g, " ").trim();
}

export function fallbackActionEvaluation(
  userType: "positive" | "negative",
  goal = "",
): ActionGoalEvaluation {
  const isNegative = userType === "negative";
  return {
    direction: isNegative ? "away" : "toward",
    score: isNegative ? -2 : 2,
    advice: "",
    evaluatedFor: normalizeGoalKey(goal),
  };
}

function resolveAiConfig(options?: ActionGoalAiOptions) {
  const apiKey = (options?.apiKey ?? process.env.OPENAI_API_KEY ?? "").trim();
  const baseUrl = (options?.baseUrl ?? process.env.OPENAI_BASE_URL ?? DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  const model = (options?.model ?? process.env.OPENAI_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  return { apiKey, baseUrl, model };
}

export function isActionGoalAiConfigured(options?: ActionGoalAiOptions): boolean {
  return Boolean(resolveAiConfig(options).apiKey);
}

function extractJsonObject(raw: string): string {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return raw;
  return raw.slice(start, end + 1);
}

function sanitizeEvaluation(
  parsed: unknown,
  goalKey: string,
): ActionGoalEvaluation | null {
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const rawDir = typeof record.direction === "string" ? record.direction.trim().toLowerCase() : "";
  if (rawDir !== "toward" && rawDir !== "away" && rawDir !== "neutral") {
    return null;
  }

  const rawScore = Number(record.score);
  let score = Number.isFinite(rawScore) ? Math.round(rawScore) : 0;
  score = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, score));

  if (rawDir === "toward" && score <= 0) {
    score = Math.max(1, Math.min(MAX_SCORE, Math.abs(score) || 2));
  } else if (rawDir === "away" && score >= 0) {
    score = -Math.max(1, Math.min(MAX_SCORE, Math.abs(score) || 2));
  } else if (rawDir === "neutral") {
    score = 0;
  }

  const advice = typeof record.advice === "string"
    ? record.advice.replace(/\s+/g, " ").trim().slice(0, 320)
    : "";

  return {
    direction: rawDir,
    score,
    advice,
    evaluatedFor: goalKey,
  };
}

export async function evaluateActionAgainstGoal(
  input: ActionGoalInput,
  options?: ActionGoalAiOptions,
): Promise<ActionGoalEvaluation | null> {
  const goalKey = normalizeGoalKey(input.goal);
  const actionText = input.actionText.replace(/\s+/g, " ").trim();
  if (!goalKey || !actionText) return null;

  const { apiKey, baseUrl, model } = resolveAiConfig(options);
  if (!apiKey) return null;

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const language: ActionGoalLanguage = input.language === "en" ? "en" : "ru";
  const system = language === "en"
    ? [
        "You evaluate a single user action against their main goal for Soulgraph.",
        "Return ONLY valid JSON: {\"direction\":\"toward\"|\"away\"|\"neutral\",\"score\":-10..10,\"advice\":\"short 1-2 sentence advice\"}.",
        "Judge both direct AND indirect effects on the goal: e.g., a workout gives energy for focused work toward the goal (toward, +3..+5); sleeping at 3 a.m. or losing control drains focus and discipline (away, -3..-8); direct work on the goal is strong toward (+6..+10).",
        "The user's good/bad choice is a strong signal of how it affected their state, but you decide the honest direction and strength (-10..+10) relative to the goal.",
        "Write advice like a live, direct mentor speaking to 'you': concrete next move, no robotic clichés.",
      ].join(" ")
    : [
        "Ты оцениваешь одно конкретное действие пользователя относительно его главной цели в Soulgraph.",
        "Верни ТОЛЬКО валидный JSON: {\"direction\":\"toward\"|\"away\"|\"neutral\",\"score\":-10..10,\"advice\":\"короткий живой совет на 1-2 предложения\"}.",
        "Учитывай и прямое, и косвенное влияние на цель: например, тренировка укрепляет тело и даёт силы на мозговой штурм и работу над целью (toward, +3..+5); поздний сон или срыв/потеря контроля подрывают фокус и энергию (away, -3..-8); прямой шаг по цели — сильный toward (+6..+10).",
        "Выбор пользователя («хорошее» или «плохое») — сильный сигнал о его состоянии, но направление (toward/away/neutral) и силу (-10..+10) по отношению к цели определяешь ты честно.",
        "В advice пиши живо на «ты», без шаблонов: что сделать следующим конкретным шагом.",
      ].join(" ");

  const user = JSON.stringify({
    goal: goalKey,
    action: actionText,
    userSignal: input.userType,
    impact: input.impact,
  });

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 180,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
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

    const parsed = JSON.parse(extractJsonObject(content));
    return sanitizeEvaluation(parsed, goalKey);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface ActionGoalStorageDeps {
  getUserProfile: (userId: string) => Promise<{ goal?: string | null } | undefined>;
  updateNewsEventGoalEvaluation: (
    userId: string,
    eventId: string,
    evaluation: ActionGoalEvaluation,
  ) => Promise<void>;
}

const inFlightEventIds = new Set<string>();

export async function scoreAndPersistEventForGoal(
  deps: ActionGoalStorageDeps,
  userId: string,
  event: Pick<
    DBNewsEvent,
    "id" | "type" | "text" | "impactMental" | "impactPhysical" | "impactMoral" | "impactFinancial"
  >,
  goalOverride?: string | null,
  options?: ActionGoalAiOptions,
): Promise<ActionGoalEvaluation | null> {
  if (!isActionGoalAiConfigured(options)) return null;
  if (inFlightEventIds.has(event.id)) return null;

  inFlightEventIds.add(event.id);
  try {
    const goalText = normalizeGoalKey(
      goalOverride !== undefined ? goalOverride : (await deps.getUserProfile(userId))?.goal,
    );
    if (!goalText) return null;

    const evaluation = await evaluateActionAgainstGoal(
      {
        goal: goalText,
        actionText: event.text,
        userType: event.type === "negative" ? "negative" : "positive",
        impact: {
          mental: event.impactMental,
          physical: event.impactPhysical,
          moral: event.impactMoral,
          financial: event.impactFinancial,
        },
        language: "ru",
      },
      options,
    );

    if (!evaluation) return null;
    await deps.updateNewsEventGoalEvaluation(userId, event.id, evaluation);
    return evaluation;
  } catch {
    return null;
  } finally {
    inFlightEventIds.delete(event.id);
  }
}

export function scheduleEventGoalEvaluation(
  deps: ActionGoalStorageDeps,
  userId: string,
  event: Pick<
    DBNewsEvent,
    "id" | "type" | "text" | "impactMental" | "impactPhysical" | "impactMoral" | "impactFinancial"
  >,
  goalOverride?: string | null,
): void {
  void scoreAndPersistEventForGoal(deps, userId, event, goalOverride).catch(() => {});
}

export function scheduleLazyBackfill(
  deps: ActionGoalStorageDeps,
  userId: string,
  goal: string,
  events: Array<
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
  limit = 3,
): void {
  const goalKey = normalizeGoalKey(goal);
  if (!goalKey || !isActionGoalAiConfigured()) return;

  const unscored = [...events]
    .filter((event) => !event.goalDirection || normalizeGoalKey(event.goalEvaluatedFor) !== goalKey)
    .sort((a, b) => b.time - a.time)
    .slice(0, limit);

  for (const event of unscored) {
    scheduleEventGoalEvaluation(deps, userId, event, goalKey);
  }
}
