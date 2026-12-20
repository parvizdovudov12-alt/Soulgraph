import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { analyzeSoulgraphLife, buildEngineAnalysis, buildSnapshot, prepareJournal } from "./soulgraphLifeAnalysis";

const originalOpenAi = process.env.OPENAI_API_KEY;
const originalModel = process.env.OPENAI_MODEL;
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

function restoreEnv() {
  if (originalOpenAi === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenAi;
  if (originalModel === undefined) delete process.env.OPENAI_MODEL;
  else process.env.OPENAI_MODEL = originalModel;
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
  assert.match(result.analysis.summary, /Ментальное|Физическое|Душевное|Финансовое/);
  assert.match(JSON.stringify(result.analysis), /Бегать по утрам/);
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

test("english analysis uses English sphere names", async () => {
  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    timezoneOffsetMinutes: 0,
    language: "en",
    events: sampleEvents,
    profile: { goal: "Run in the morning" },
  }, { enableLlm: false });

  assert.match(result.analysis.summary, /Mental|Physical|Spiritual|Financial/);
  assert.doesNotMatch(result.analysis.headline, /Индекс/);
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

test("LLM enhancement uses OPENAI_MODEL and keeps the four sections", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-4.1-mini";
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;

  const calls: Array<{ url: string; model: string }> = [];
  const payload = {
    headline: "Пробежка держит курс",
    summary: "Индекс опирается на физическое состояние.",
    closer: [{ title: "Утренняя пробежка", detail: "Поднимает физическое." }],
    further: [{ title: "Лёг спать в три ночи", detail: "Снижает восстановление." }],
    attention: [{ title: "Сон", detail: "Поздний сон уже повторяется как риск." }],
    strengths: [{ title: "Физическое", detail: "Пробежка даёт лучший вклад." }],
    weaknesses: [{ title: "Восстановление", detail: "Поздний сон ослабляет неделю." }],
  };

  const result = await analyzeSoulgraphLife({
    today: "2026-12-19",
    events: sampleEvents,
    language: "ru",
  }, {
    fetchImpl: (async (input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
      calls.push({ url: String(input), model: body.model ?? "" });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(payload) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
  });

  assert.equal(result.enhanced, true);
  assert.equal(result.analysis.source, "engine+llm");
  assert.equal(result.analysis.headline, "Пробежка держит курс");
  assert.equal(calls[0]?.model, "gpt-4.1-mini");
  assert.match(calls[0]?.url ?? "", /chat\/completions/);
});
