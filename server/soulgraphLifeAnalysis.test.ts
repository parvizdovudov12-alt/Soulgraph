import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  analyzeSoulgraphLife,
  askSoulgraphAdvisor,
  buildAnalysisPrompt,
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

afterEach(() => {
  restoreEnv();
});

test("engine analysis covers closer, further, attention, strengths and weaknesses from real events", async () => {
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

  assert.equal(result.analysis.source, "engine");
  assert.equal(result.snapshot.eventCount, 3);
  assert.ok(result.snapshot.lifeIndex !== 0);
  assert.ok(result.analysis.closer.some((item) => /пробежка|работа/i.test(item.title)));
  assert.ok(result.analysis.further.some((item) => /три ночи/i.test(item.title)));
  assert.ok(result.analysis.attention.length > 0);
  assert.ok(result.analysis.strengths.length > 0);
  assert.ok(result.analysis.weaknesses.length > 0);
  assert.match(result.analysis.summary, /Бегать по утрам/);
  assert.match(JSON.stringify(result.analysis), /Бегать по утрам/);
  assert.doesNotMatch(JSON.stringify(result.analysis), /Событие поднимает индекс|Это совпадает с движением к цели/);
});

test("fallback explains cause and effect against a product goal", async () => {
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

  const closer = result.analysis.closer.map((item) => `${item.title} ${item.detail}`).join(" ");
  const further = result.analysis.further.map((item) => `${item.title} ${item.detail}`).join(" ");
  const attention = result.analysis.attention.map((item) => `${item.title} ${item.detail}`).join(" ");

  assert.match(closer, /Подключил ИИ/);
  assert.match(closer, /ключевая возможность|по существу/i);
  assert.match(closer, /Тренировка/);
  assert.match(closer, /сил|ясност|мозгов/i);
  assert.match(further, /3 ночи|три ночи/i);
  assert.match(further, /фокус|недосып|сил/i);
  assert.match(attention, /восстанов|сон|лечь|сил/i);
  assert.equal(result.snapshot.stage, "recover");
  assert.doesNotMatch(JSON.stringify(result.analysis), /\+8 Mental|поднимает индекс/);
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
  assert.match(result.analysis.attention.map((item) => item.detail).join(" "), /маркетинг|пользовател|канал/i);
});

test("empty journal still returns all four requested sections", async () => {
  const journal = prepareJournal({
    today: "2026-12-19",
    language: "ru",
    events: [],
    profile: { goal: null },
  });
  const analysis = buildEngineAnalysis(journal, buildSnapshot(journal));
  assert.match(analysis.headline, /мало данных/i);
  assert.equal(analysis.closer.length > 0, true);
  assert.equal(analysis.further.length > 0, true);
  assert.equal(analysis.attention.length > 0, true);
  assert.equal(analysis.strengths.length > 0, true);
  assert.equal(analysis.weaknesses.length > 0, true);
});

test("english analysis stays in English and keeps the goal in view", async () => {
  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "en",
    events: sampleEvents,
    profile: { goal: "Run in the morning" },
  }, { enableLlm: false });

  assert.match(result.analysis.summary, /Run in the morning/);
  assert.doesNotMatch(result.analysis.headline, /Индекс|цель/);
  assert.match(result.analysis.closer.map((item) => item.detail).join(" "), /goal|toward|moves/i);
});

test("analysis prompt sends goal, chronology, tasks and asks for causal stage-aware reasoning", () => {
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
  };

  assert.match(prompt.system, /cause and effect|причин/i);
  assert.match(prompt.system, /indirect/i);
  assert.match(prompt.system, /stage/i);
  assert.equal(payload.goal.title, "Доделать Soulgraph");
  assert.equal(payload.recentEvents.at(-1)?.text, "Лёг спать в 3 ночи");
  assert.equal(payload.tasks.history[0]?.text, "Закрыть баг оплаты");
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
  assert.ok(result.analysis.closer.length > 0);
  assert.ok(result.analysis.weaknesses.length > 0);
});

test("LLM enhancement uses OPENAI_MODEL, OPENAI_BASE_URL and enough output tokens", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-4.1-mini";
  process.env.OPENAI_BASE_URL = "https://api.proxyapi.ru/openai/v1";
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const calls: Array<{ url: string; model: string; maxTokens: number; system: string }> = [];
  const payload = {
    headline: "ИИ уже подключён, цель сдвинулась",
    summary: "Подключение ИИ закрыло ключевой кусок продукта, дальше нужен выход к людям.",
    closer: [{ title: "Подключил ИИ", detail: "Ключевая возможность продукта уже работает." }],
    further: [{ title: "Лёг спать в 3 ночи", detail: "Недосып съест завтрашний фокус." }],
    attention: [{ title: "Пора к пользователям", detail: "После сборки следующий этап — маркетинг и первые люди." }],
    strengths: [{ title: "Прямой прогресс", detail: "Подключение ИИ — опора цели." }],
    weaknesses: [{ title: "Сон", detail: "Поздний сон уже повторяется как риск." }],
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
  assert.equal(result.analysis.headline, "ИИ уже подключён, цель сдвинулась");
  assert.equal(calls[0]?.model, "gpt-4.1-mini");
  assert.equal(calls[0]?.maxTokens >= 2000, true);
  assert.match(calls[0]?.url ?? "", /api\.proxyapi\.ru\/openai\/v1\/chat\/completions/);
  assert.match(calls[0]?.system ?? "", /goal is the anchor/i);
});

test("follow-up questions use the same goal-driven journal context", async () => {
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
  assert.match(asked.reply.answer, /спорт|Тренировка/i);
  assert.match(asked.reply.answer, /Soulgraph|сил|ясност/i);

  const next = await askSoulgraphAdvisor({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "ru",
    events: soulgraphEvents,
    profile: { goal: "Доделать Soulgraph" },
    question: "Что делать дальше по цели?",
  }, { enableLlm: false });

  assert.match(next.reply.answer, /следующий шаг/i);
  assert.match(next.reply.answer, /восстанов|лечь|сил/i);
  assert.doesNotMatch(next.reply.answer, /Приближает: Подключил ИИ/);
});
