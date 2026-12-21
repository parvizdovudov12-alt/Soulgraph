import { createHash } from "crypto";
import { z } from "zod";

export type GoalAiLanguage = "ru" | "en";

export interface StoredGoalEvent {
  id: string;
  time: number;
  type: string;
  text: string;
  impactMental: number;
  impactPhysical: number;
  impactMoral: number;
  impactFinancial: number;
}

export interface GoalAiEventInput {
  id: string;
  time: number;
  type: "positive" | "negative";
  text: string;
  impact: {
    mental: number;
    physical: number;
    moral: number;
    financial: number;
  };
}

export interface GoalAiDirectionItem {
  eventId: string;
  title: string;
  explanation: string;
}

export interface GoalAiRequest {
  goal: string;
  language: GoalAiLanguage;
  events: GoalAiEventInput[];
}

export interface GoalAiResult {
  summary: string;
  toward: GoalAiDirectionItem[];
  away: GoalAiDirectionItem[];
  suggestions: string[];
  model: string;
  generatedAt: string;
}

const DEFAULT_MODEL = "gpt-4o-mini";
const MAX_EVENTS = 24;
const MAX_EVENT_TEXT = 180;
const MAX_GOAL_TEXT = 300;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MIN_GAP_MS = 30 * 1000;
const HOURLY_LIMIT = 10;

const directionItemSchema = z.object({
  eventId: z.string().trim().min(1).max(80),
  explanation: z.string().trim().min(1).max(700),
});

const modelResponseSchema = z.object({
  summary: z.string().trim().min(1).max(1200),
  toward: z.array(directionItemSchema).max(8),
  away: z.array(directionItemSchema).max(8),
  suggestions: z.array(z.string().trim().min(1).max(360)).max(5),
});

export class AiNotConfiguredError extends Error {
  readonly code = "ai_not_configured";

  constructor() {
    super("AI not configured");
    this.name = "AiNotConfiguredError";
  }
}

export class AiRateLimitError extends Error {
  readonly code = "ai_rate_limited";
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super("Too many AI analysis requests. Please wait and try again.");
    this.name = "AiRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface QuotaState {
  hourStart: number;
  count: number;
  lastUncachedAt: number;
}

const quotaByUser = new Map<string, QuotaState>();
const analysisCache = new Map<string, { expiresAt: number; result: GoalAiResult }>();

export function getGoalAiModel() {
  const configured = process.env.OPENAI_MODEL?.trim();
  return configured || DEFAULT_MODEL;
}

export function getGoalAiBaseUrl() {
  const configured = process.env.OPENAI_BASE_URL?.trim();
  return (configured || "https://api.openai.com/v1").replace(/\/$/, "");
}

export function isGoalAiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function resetGoalAiStateForTests() {
  quotaByUser.clear();
  analysisCache.clear();
}

function clampImpact(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1000, Math.min(1000, Math.round(value)));
}

function compactText(value: string, maxLength: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function selectEventsForAnalysis(events: StoredGoalEvent[]): GoalAiEventInput[] {
  return [...events]
    .filter((event) => typeof event.id === "string" && event.id.trim().length > 0 && typeof event.text === "string")
    .map((event) => ({
      id: event.id.trim().slice(0, 80),
      time: Number(event.time),
      type: event.type === "negative" ? "negative" as const : "positive" as const,
      text: compactText(event.text, MAX_EVENT_TEXT),
      impact: {
        mental: clampImpact(event.impactMental),
        physical: clampImpact(event.impactPhysical),
        moral: clampImpact(event.impactMoral),
        financial: clampImpact(event.impactFinancial),
      },
    }))
    .filter((event) => Number.isFinite(event.time) && event.text.length > 0)
    .sort((a, b) => a.time - b.time)
    .slice(-MAX_EVENTS);
}

export function normalizeGoalText(goal: string) {
  return compactText(goal, MAX_GOAL_TEXT);
}

export function buildGoalAnalysisCacheKey(userId: string, payload: GoalAiRequest) {
  const fingerprint = JSON.stringify({
    goal: payload.goal,
    language: payload.language,
    events: payload.events.map((event) => [event.id, event.time, event.type, event.text, event.impact]),
  });

  return createHash("sha256").update(userId).update("\n").update(fingerprint).digest("hex");
}

export function readCachedGoalAnalysis(cacheKey: string, now = Date.now()): GoalAiResult | null {
  const cached = analysisCache.get(cacheKey);
  if (!cached) return null;
  if (cached.expiresAt <= now) {
    analysisCache.delete(cacheKey);
    return null;
  }
  return cached.result;
}

export function rememberGoalAnalysis(cacheKey: string, result: GoalAiResult, now = Date.now()) {
  analysisCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, result });
}

export function consumeGoalAnalysisQuota(userId: string, now = Date.now()) {
  const state = quotaByUser.get(userId) ?? { hourStart: now, count: 0, lastUncachedAt: 0 };

  if (now - state.hourStart >= 60 * 60 * 1000) {
    state.hourStart = now;
    state.count = 0;
  }

  if (state.lastUncachedAt > 0) {
    const remainingGap = MIN_GAP_MS - (now - state.lastUncachedAt);
    if (remainingGap > 0) {
      throw new AiRateLimitError(Math.max(1, Math.ceil(remainingGap / 1000)));
    }
  }

  if (state.count >= HOURLY_LIMIT) {
    const retryAfterSeconds = Math.max(1, Math.ceil((state.hourStart + 60 * 60 * 1000 - now) / 1000));
    throw new AiRateLimitError(retryAfterSeconds);
  }

  state.count += 1;
  state.lastUncachedAt = now;
  quotaByUser.set(userId, state);
}

function buildSystemPrompt(language: GoalAiLanguage) {
  if (language === "ru") {
    return [
      "Ты стратегический наставник: разбираешь журнал Soulgraph относительно цели пользователя.",
      "Цель — якорь. Каждое событие объясняй через живую причинно-следственную связь: как именно оно приближает или отдаляет.",
      "Учитывай косвенные связи. Тренировка может приближать к продуктовой цели, потому что возвращает силы и ясность для глубокой работы. Поздний сон отдаляет, потому что недосып съедает завтрашний фокус.",
      "Прямой шаг по продукту, например подключение ИИ, приближает, потому что ключевая возможность уже работает.",
      "Не пересказывай баллы сфер и не пиши шаблоны вроде «событие поднимает индекс» или «это совпадает с целью».",
      "По свежим событиям определи текущий этап и дай конкретные следующие шаги: сборка, выход к людям, исполнение или восстановление.",
      "toward может быть пустым массивом. Если ни одно событие не приближает к цели, или все события нейтральны и не связаны с целью, оставь toward пустым.",
      "Не клади событие в toward только потому, что оно положительное или приятное.",
      "away тоже может быть пустым. Туда попадают только события, которые реально отдаляют от цели.",
      "В toward и away указывай только eventId из входного списка.",
      "explanation — 1-3 конкретных предложения про это событие и его связь с целью.",
      "Если toward пуст, suggestions обязательны: 2-4 конкретных первых шага именно к этой цели, которые можно сделать сегодня.",
      "Если toward не пуст, suggestions — тоже 2-4 конкретных следующих шага с учётом этапа.",
      "Не выдумывай события, факты и id.",
      "Пиши живым русским языком. Верни только JSON по схеме.",
    ].join(" ");
  }

  return [
    "You are a strategic mentor reviewing a Soulgraph journal against the user's goal.",
    "The goal is the anchor. Explain real cause and effect: how each event moves the person closer or further.",
    "Include indirect links. Training can help a product goal by restoring energy and mental clarity. Late sleep pulls away because it drains tomorrow's focus.",
    "A direct product milestone, such as connecting AI, moves the goal closer because a core capability is now live.",
    "Do not restate sphere scores or write templates like 'the event raises the index' or 'this matches the goal'.",
    "Infer the current stage from recent events and give concrete next steps: build, distribution, execution, or recovery.",
    "toward may be an empty array. If no event moves the user closer, or every event is neutral and unrelated to the goal, leave toward empty.",
    "Do not put an event in toward only because it is positive or pleasant.",
    "away may also be empty. Include only events that really move the user away from the goal.",
    "toward and away may only use eventId values from the input.",
    "explanation is 1-3 concrete sentences about that event and its link to the goal.",
    "If toward is empty, suggestions are required: 2-4 concrete first steps toward this goal that can be done today.",
    "If toward is not empty, suggestions are still 2-4 concrete next steps that match the current stage.",
    "Do not invent events, facts, or ids.",
    "Write in natural English. Return JSON only.",
  ].join(" ");
}

async function completeGoalAi(
  fetchImpl: typeof fetch,
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const chatText = await completeGoalChat(fetchImpl, `${baseUrl}/chat/completions`, apiKey, model, system, user);
  if (chatText) return chatText;
  return completeGoalResponses(fetchImpl, `${baseUrl}/responses`, apiKey, model, system, user);
}

async function completeGoalChat(
  fetchImpl: typeof fetch,
  endpoint: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 2200,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (!response.ok) {
    return "";
  }

  const data = await response.json() as { choices?: { message?: { content?: string } }[] };
  const chatText = data.choices?.[0]?.message?.content?.trim() ?? "";
  return chatText || extractOutputText(data);
}

async function completeGoalResponses(
  fetchImpl: typeof fetch,
  endpoint: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      model,
      max_output_tokens: 2200,
      input: [
        {
          role: "system",
          content: [{ type: "input_text", text: system }],
        },
        {
          role: "user",
          content: [{ type: "input_text", text: user }],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "soulgraph_goal_direction",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              summary: { type: "string" },
              toward: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    eventId: { type: "string" },
                    explanation: { type: "string" },
                  },
                  required: ["eventId", "explanation"],
                },
              },
              away: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    eventId: { type: "string" },
                    explanation: { type: "string" },
                  },
                  required: ["eventId", "explanation"],
                },
              },
              suggestions: {
                type: "array",
                minItems: 2,
                items: { type: "string" },
              },
            },
            required: ["summary", "toward", "away", "suggestions"],
          },
        },
      },
    }),
  });

  if (!response.ok) {
    console.error(`OpenAI goal analysis failed with status ${response.status}`);
    throw new Error("OpenAI request failed");
  }

  return extractOutputText(await response.json());
}

function extractOutputText(responseJson: unknown): string {
  if (!responseJson || typeof responseJson !== "object") return "";

  const record = responseJson as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ text?: unknown; json?: unknown }> }>;
  };

  if (typeof record.output_text === "string" && record.output_text.trim()) {
    return record.output_text;
  }

  const output = Array.isArray(record.output) ? record.output : [];
  const textParts: string[] = [];

  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const part of content) {
      if (typeof part?.text === "string") {
        textParts.push(part.text);
      } else if (part?.json && typeof part.json === "object") {
        textParts.push(JSON.stringify(part.json));
      }
    }
  }

  return textParts.join("").trim();
}

function parseModelJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

function limitModelLists(value: unknown) {
  if (!value || typeof value !== "object") return value;
  const record = value as { toward?: unknown; away?: unknown; suggestions?: unknown };
  return {
    ...record,
    toward: Array.isArray(record.toward) ? record.toward.slice(0, 8) : record.toward,
    away: Array.isArray(record.away) ? record.away.slice(0, 8) : record.away,
    suggestions: Array.isArray(record.suggestions) ? record.suggestions.slice(0, 5) : record.suggestions,
  };
}

function attachKnownEvents(
  items: Array<{ eventId: string; explanation: string }>,
  events: GoalAiEventInput[],
): GoalAiDirectionItem[] {
  const eventsById = new Map(events.map((event) => [event.id, event]));
  const seen = new Set<string>();
  const attached: GoalAiDirectionItem[] = [];

  for (const item of items) {
    const event = eventsById.get(item.eventId);
    if (!event || seen.has(event.id)) continue;
    seen.add(event.id);
    attached.push({
      eventId: event.id,
      title: event.text,
      explanation: item.explanation,
    });
  }

  return attached;
}

export function validateGoalAiResult(value: unknown, events: GoalAiEventInput[]): Omit<GoalAiResult, "model" | "generatedAt"> {
  const parsed = modelResponseSchema.parse(limitModelLists(value));
  const toward = attachKnownEvents(parsed.toward, events);
  const away = attachKnownEvents(parsed.away, events);

  if (toward.length === 0 && parsed.suggestions.length < 2) {
    throw new Error("Next steps are required when no event moves toward the goal");
  }

  return {
    summary: parsed.summary,
    toward,
    away,
    suggestions: parsed.suggestions,
  };
}

export async function analyzeGoalWithAi(
  payload: GoalAiRequest,
  options?: { fetchImpl?: typeof fetch },
): Promise<GoalAiResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiNotConfiguredError();
  }

  const model = getGoalAiModel();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const baseUrl = getGoalAiBaseUrl();
  const system = buildSystemPrompt(payload.language);
  const user = JSON.stringify({
    goal: payload.goal,
    language: payload.language,
    events: payload.events,
  });

  const outputText = await completeGoalAi(fetchImpl, baseUrl, apiKey, model, system, user);
  if (!outputText) {
    throw new Error("OpenAI response did not include JSON text");
  }

  const validated = validateGoalAiResult(parseModelJson(outputText), payload.events);

  return {
    ...validated,
    model,
    generatedAt: new Date().toISOString(),
  };
}
