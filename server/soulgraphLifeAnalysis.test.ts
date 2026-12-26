import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  analyzeSoulgraphLife,
  askSoulgraphAdvisor,
  buildAnalysisPrompt,
  buildAskPrompt,
  buildEngineAnalysis,
  buildSnapshot,
  prepareJournal,
} from "./soulgraphLifeAnalysis";

const originalOpenAi = process.env.OPENAI_API_KEY;
const originalModel = process.env.OPENAI_MODEL;
const originalBaseUrl = process.env.OPENAI_BASE_URL;
const originalXai = process.env.XAI_API_KEY;
const originalGrok = process.env.GROK_API_KEY;

const sampleEvents = [
  {
    id: "run",
    time: Date.UTC(2026, 11, 19, 4, 20) / 1000,
    type: "positive",
    text: "Утренняя пробежка",
    impactMental: 3,
    impactPhysical: 10,
    impactMoral: 0,
    impactFinancial: 0,
  },
  {
    id: "work",
    time: Date.UTC(2026, 11, 19, 8, 0) / 1000,
    type: "positive",
    text: "Глубокая работа",
    impactMental: 8,
    impactPhysical: 0,
    impactMoral: 0,
    impactFinancial: 4,
  },
  {
    id: "late",
    time: Date.UTC(2026, 11, 18, 22, 10) / 1000,
    type: "negative",
    text: "Лёг спать в три ночи",
    impactMental: -4,
    impactPhysical: -6,
    impactMoral: 0,
    impactFinancial: 0,
  },
];

const soulgraphEvents = [
  {
    id: "ai",
    time: Date.UTC(2026, 11, 18, 10, 0) / 1000,
    type: "positive",
    text: "Подключил ИИ",
    impactMental: 8,
    impactPhysical: 0,
    impactMoral: 2,
    impactFinancial: 4,
  },
  {
    id: "train",
    time: Date.UTC(2026, 11, 19, 7, 0) / 1000,
    type: "positive",
    text: "Тренировка",
    impactMental: 3,
    impactPhysical: 10,
    impactMoral: 0,
    impactFinancial: 0,
  },
  {
    id: "late",
    time: Date.UTC(2026, 11, 19, 23, 10) / 1000,
    type: "negative",
    text: "Лёг спать в 3 ночи",
    impactMental: -4,
    impactPhysical: -6,
    impactMoral: 0,
    impactFinancial: 0,
  },
];

function restoreEnv() {
  if (originalOpenAi === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenAi;
  if (originalModel === undefined) delete process.env.OPENAI_MODEL;
  else process.env.OPENAI_MODEL = originalModel;
  if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
  else process.env.OPENAI_BASE_URL = originalBaseUrl;
  if (originalXai === undefined) delete process.env.XAI_API_KEY;
  else process.env.XAI_API_KEY = originalXai;
  if (originalGrok === undefined) delete process.env.GROK_API_KEY;
  else process.env.GROK_API_KEY = originalGrok;
}

function analysisText(analysis: { mistakes: string; nextSteps: string }) {
  return `${analysis.mistakes} ${analysis.nextSteps}`;
}

afterEach(() => {
  restoreEnv();
});

test("engine analysis talks like a person about what is off and what to do next", async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: -180,
    language: "ru",
    events: sampleEvents,
    profile: { goal: "Бегать по утрам" },
    tasks: [],
  }, { enableLlm: false });

  const text = analysisText(result.analysis);
  assert.equal(result.analysis.source, "engine");
  assert.equal(result.snapshot.eventCount, 3);
  assert.ok(result.snapshot.lifeIndex !== 0);
  assert.equal(typeof result.analysis.mistakes, "string");
  assert.equal(typeof result.analysis.nextSteps, "string");
  assert.match(result.analysis.mistakes, /ты /i);
  assert.match(result.analysis.mistakes, /сон|режим/i);
  assert.match(result.analysis.nextSteps, /ляг|сил|шаг/i);
  assert.match(text, /Бегать по утрам/);
  assert.doesNotMatch(text, /«Лёг спать в три ночи»|«Утренняя пробежка»|Запишите|Добавьте|Сначала вернуть силы/);
  assert.doesNotMatch(text, /\bвы\b|\bВы\b|Закройте|Следите/);
  assert.equal("closer" in result.analysis, false);
  assert.equal("further" in result.analysis, false);
  assert.equal("attention" in result.analysis, false);
  assert.equal("strengths" in result.analysis, false);
  assert.equal("weaknesses" in result.analysis, false);
});

test("fallback explains cause and effect against a product goal without quoting the log", async () => {
  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "ru",
    events: soulgraphEvents,
    profile: { goal: "Доделать Soulgraph" },
    tasks: [{
      id: "post",
      text: "Написать пост о запуске",
      impact: { mental: 2, physical: 0, moral: 0, financial: 2 },
      completedDates: [],
      missedDates: ["2026-12-18"],
    }],
  }, { enableLlm: false });

  assert.match(result.analysis.mistakes, /сон|режим/i);
  assert.match(result.analysis.mistakes, /голов|энерг|сил/i);
  assert.match(result.analysis.nextSteps, /ляг|сил|объём/i);
  assert.equal(result.snapshot.stage, "recover");
  assert.doesNotMatch(analysisText(result.analysis), /«Лёг спать в 3 ночи»|«Подключил ИИ»|\+8 Mental|поднимает индекс/);
});

test("after core product work without sleep debt the next stage is distribution", async () => {
  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "ru",
    events: soulgraphEvents.filter((event) => event.id !== "late"),
    profile: { goal: "Доделать Soulgraph" },
  }, { enableLlm: false });

  assert.equal(result.snapshot.stage, "distribute");
  assert.match(result.analysis.nextSteps, /канал|человек|покажи/i);
  assert.doesNotMatch(result.analysis.nextSteps, /Сначала вернуть силы|Добавьте ещё несколько честных записей/);
});

test("empty journal still returns both conversational answers", async () => {
  const journal = prepareJournal({
    today: "2026-12-19",
    language: "ru",
    events: [],
    profile: { goal: null },
  });
  const analysis = buildEngineAnalysis(journal, buildSnapshot(journal));
  assert.equal(analysis.mistakes.length > 0, true);
  assert.equal(analysis.nextSteps.length > 0, true);
  assert.match(analysis.mistakes, /пуст|нет/i);
  assert.match(analysis.nextSteps, /сделай|запиши/i);
});

test("english analysis stays in English and keeps the goal in view", async () => {
  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "en",
    events: sampleEvents,
    profile: { goal: "Run in the morning" },
  }, { enableLlm: false });

  assert.match(analysisText(result.analysis), /Run in the morning/);
  assert.doesNotMatch(analysisText(result.analysis), /Индекс|цель|ты /);
  assert.match(result.analysis.mistakes, /sleep|energy|head/i);
});

test("analysis prompt asks for a direct ты conversation and forbids quoting the log", () => {
  const journal = prepareJournal({
    today: "2026-12-19",
    language: "ru",
    events: soulgraphEvents,
    profile: { goal: "Доделать Soulgraph", createdAt: "2026-12-01" },
    tasks: [{
      id: "ship",
      text: "Закрыть баг оплаты",
      impact: { mental: 3, physical: 0, moral: 0, financial: 2 },
      completedDates: ["2026-12-18"],
      missedDates: [],
    }],
  });
  const snapshot = buildSnapshot(journal);
  const local = buildEngineAnalysis(journal, snapshot);
  const prompt = buildAnalysisPrompt(local, journal, snapshot);
  const payload = JSON.parse(prompt.user) as {
    goal: { title: string; stage: string };
    recentEvents: Array<{ text: string }>;
    tasks: { history: Array<{ text: string }> };
    schema: { mistakes: unknown; nextSteps: unknown };
  };

  assert.match(prompt.system, /«ты»/);
  assert.match(prompt.system, /Do not quote or list the user's log entries/i);
  assert.match(prompt.system, /What is going wrong right now/i);
  assert.match(prompt.system, /What to do instead/i);
  assert.match(prompt.system, /sleep, energy, focus/i);
  assert.match(prompt.system, /mistakes and nextSteps/);
  assert.doesNotMatch(prompt.system, /Each item is \{title, detail\}/);
  assert.equal(payload.goal.title, "Доделать Soulgraph");
  assert.equal(payload.recentEvents.at(-1)?.text, "Лёг спать в 3 ночи");
  assert.equal(payload.tasks.history[0]?.text, "Закрыть баг оплаты");
  assert.equal(payload.schema.mistakes, "");
  assert.equal(payload.schema.nextSteps, "");

  const ask = buildAskPrompt("локальный ответ", journal, snapshot, local, "Что делать дальше?");
  assert.match(ask.system, /«ты»/);
  assert.match(ask.system, /Do not quote log entries/i);
});

test("LLM enhancement falls back to the engine when the model fails", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-4o-mini";
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    events: sampleEvents,
    language: "ru",
  }, {
    fetchImpl: (async () => new Response("nope", { status: 500 })) as typeof fetch,
  });

  assert.equal(result.enhanced, false);
  assert.equal(result.analysis.source, "engine");
  assert.ok(result.analysis.mistakes.length > 0);
  assert.ok(result.analysis.nextSteps.length > 0);
});

test("LLM enhancement uses OPENAI_MODEL, OPENAI_BASE_URL and enough output tokens", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-4.1-mini";
  process.env.OPENAI_BASE_URL = "https://api.proxyapi.ru/openai/v1";
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const calls: Array<{ url: string; model: string; maxTokens: number; system: string }> = [];
  const payload = {
    mistakes: "Ты сейчас сбиваешь себе режим, и из-за этого работа буксует.",
    nextSteps: "Сегодня закрой один короткий шаг и ляг вовремя.",
  };

  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    events: soulgraphEvents,
    language: "ru",
    profile: { goal: "Доделать Soulgraph" },
  }, {
    fetchImpl: (async (input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        model?: string;
        max_tokens?: number;
        messages?: Array<{ content?: string }>;
      };
      calls.push({
        url: String(input),
        model: body.model ?? "",
        maxTokens: body.max_tokens ?? 0,
        system: body.messages?.[0]?.content ?? "",
      });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(payload) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
  });

  assert.equal(result.enhanced, true);
  assert.equal(result.analysis.source, "engine+llm");
  assert.equal(result.analysis.mistakes, payload.mistakes);
  assert.equal(result.analysis.nextSteps, payload.nextSteps);
  assert.equal(calls[0]?.model, "gpt-4.1-mini");
  assert.equal(calls[0]?.maxTokens >= 2000, true);
  assert.match(calls[0]?.url ?? "", /api\.proxyapi\.ru\/openai\/v1\/chat\/completions/);
  assert.match(calls[0]?.system ?? "", /goal is the anchor/i);
});

test("follow-up questions stay conversational and goal-driven", async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const asked = await askSoulgraphAdvisor({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "ru",
    events: soulgraphEvents,
    profile: { goal: "Доделать Soulgraph" },
    question: "Как обстоят дела со спортом?",
  }, { enableLlm: false });

  assert.equal(asked.reply.source, "engine");
  assert.match(asked.reply.answer, /движен|спорт|нагрузк/i);
  assert.match(asked.reply.answer, /Soulgraph|сил|ясност/i);
  assert.doesNotMatch(asked.reply.answer, /«Тренировка»|По спорту в журнале/);

  const next = await askSoulgraphAdvisor({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "ru",
    events: soulgraphEvents,
    profile: { goal: "Доделать Soulgraph" },
    question: "Что делать дальше по цели?",
  }, { enableLlm: false });

  assert.match(next.reply.answer, /ты /i);
  assert.match(next.reply.answer, /ляг|сил|шаг/i);
  assert.doesNotMatch(next.reply.answer, /Приближает: Подключил ИИ|«Лёг спать в 3 ночи»/);
});
