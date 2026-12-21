import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "node:test";
import express from "express";
import { createGoalAnalysisHandler, type GoalAnalysisContext } from "./goalAnalysisHandler";
import {
  analyzeGoalWithAi,
  AiNotConfiguredError,
  resetGoalAiStateForTests,
  selectEventsForAnalysis,
  type StoredGoalEvent,
} from "./goalAi";

const originalKey = process.env.OPENAI_API_KEY;
const originalModel = process.env.OPENAI_MODEL;
const originalBaseUrl = process.env.OPENAI_BASE_URL;
const originalFetch = globalThis.fetch;
const httpFetch = originalFetch;

const sampleEvents: StoredGoalEvent[] = [
  {
    id: "run",
    time: 1_700_000_000,
    type: "positive",
    text: "Утренняя пробежка 5 км",
    impactMental: 1,
    impactPhysical: 4,
    impactMoral: 0,
    impactFinancial: 0,
  },
  {
    id: "late",
    time: 1_700_004_000,
    type: "negative",
    text: "Лёг спать в три ночи",
    impactMental: -2,
    impactPhysical: -3,
    impactMoral: 0,
    impactFinancial: 0,
  },
];

const modelPayload = {
  summary: "Пробежка держит курс, а поздний сон уводит от цели.",
  toward: [{ eventId: "run", explanation: "Утренняя пробежка 5 км прямо двигает к цели бегать по утрам." }],
  away: [{ eventId: "late", explanation: "Сон в три ночи отдаляет от режима до полуночи." }],
  suggestions: ["Лечь сегодня до полуночи", "Повторить короткую пробежку завтра"],
};

function restoreEnv() {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  if (originalModel === undefined) delete process.env.OPENAI_MODEL;
  else process.env.OPENAI_MODEL = originalModel;
  if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
  else process.env.OPENAI_BASE_URL = originalBaseUrl;
  globalThis.fetch = originalFetch;
  resetGoalAiStateForTests();
}

afterEach(() => {
  restoreEnv();
});

function mockOpenAi(payload: unknown = modelPayload) {
  const calls: Array<{ url: string; body: any; authorization: string | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? "{}")),
      authorization: new Headers(init?.headers).get("authorization"),
    });
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(payload) } }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

async function withHandler(
  context: GoalAnalysisContext,
  run: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const headerUser = req.header("x-test-user");
    req.session = {
      userId: headerUser || undefined,
      destroy(callback) {
        callback();
      },
    };
    next();
  });
  app.post("/api/goal-analysis/ai", createGoalAnalysisHandler({
    loadUserGoalContext: async () => context,
  }));

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("selectEventsForAnalysis keeps a compact recent slice and drops extra fields", () => {
  const events = Array.from({ length: 30 }, (_, index) => ({
    id: `event-${index}`,
    time: 1_000 + index,
    type: index % 2 === 0 ? "positive" : "negative",
    text: `Событие ${index} ${"длинный текст ".repeat(20)}`,
    impactMental: 5000,
    impactPhysical: Number.NaN,
    impactMoral: -20,
    impactFinancial: 1.6,
  }));

  const selected = selectEventsForAnalysis(events);

  assert.equal(selected.length, 24);
  assert.equal(selected[0]?.id, "event-6");
  assert.equal(selected.at(-1)?.id, "event-29");
  assert.ok((selected[0]?.text.length ?? 0) <= 180);
  assert.equal(selected[0]?.impact.mental, 1000);
  assert.equal(selected[0]?.impact.physical, 0);
  assert.equal(selected[0]?.impact.financial, 2);
  assert.deepEqual(Object.keys(selected[0] ?? {}).sort(), ["id", "impact", "text", "time", "type"]);
});

test("analyzeGoalWithAi throws a clear error when the key is missing", async () => {
  delete process.env.OPENAI_API_KEY;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error("fetch should not run");
  }) as typeof fetch;

  await assert.rejects(
    () => analyzeGoalWithAi({
      goal: "Бегать по утрам",
      language: "ru",
      events: selectEventsForAnalysis(sampleEvents),
    }),
    (error: unknown) => error instanceof AiNotConfiguredError && error.message === "AI not configured",
  );
  assert.equal(called, false);
});

test("analyzeGoalWithAi validates mocked JSON and drops unknown events", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  delete process.env.OPENAI_MODEL;
  const calls = mockOpenAi({
    ...modelPayload,
    toward: [
      ...modelPayload.toward,
      { eventId: "invented", explanation: "Этого события не было." },
    ],
  });

  const result = await analyzeGoalWithAi({
    goal: "Бегать по утрам и ложиться до полуночи",
    language: "ru",
    events: selectEventsForAnalysis(sampleEvents),
  });

  assert.equal(result.model, "gpt-4o-mini");
  assert.deepEqual(result.toward.map((item) => item.eventId), ["run"]);
  assert.equal(result.toward[0]?.title, "Утренняя пробежка 5 км");
  assert.equal(result.away[0]?.eventId, "late");
  assert.equal(result.suggestions.length, 2);
  assert.equal(calls[0]?.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(calls[0]?.body.model, "gpt-4o-mini");
  assert.equal(calls[0]?.body.max_tokens >= 2000, true);
  assert.equal(calls[0]?.authorization, "Bearer test-key");

  const userText = calls[0]?.body.messages[1].content as string;
  assert.match(userText, /Утренняя пробежка/);
  assert.doesNotMatch(userText, /invented|media|password|email/i);
});

test("endpoint returns AI not configured without calling the model", async () => {
  delete process.env.OPENAI_API_KEY;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error("fetch should not run");
  }) as typeof fetch;

  await withHandler({
    hasPremium: true,
    goal: "Бегать по утрам",
    events: sampleEvents,
  }, async (baseUrl) => {
    const response = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ language: "ru", goal: "чужая цель", events: [{ text: "секрет" }] }),
    });
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.message, "AI not configured");
    assert.equal(body.code, "ai_not_configured");
    assert.equal(called, false);
  });
});

test("endpoint requires auth and uses stored goal and events, not the request body", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-4o-mini";
  const calls = mockOpenAi();

  await withHandler({
    hasPremium: false,
    goal: "Бегать по утрам и ложиться до полуночи",
    events: sampleEvents,
  }, async (baseUrl) => {
    const anonymous = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(anonymous.status, 401);

    const premium = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ goal: "другая цель", events: [{ id: "x", text: "секрет из браузера" }] }),
    });
    assert.equal(premium.status, 402);
    assert.equal(calls.length, 0);
  });

  await withHandler({
    hasPremium: true,
    goal: "Бегать по утрам и ложиться до полуночи",
    events: sampleEvents,
  }, async (baseUrl) => {
    const response = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ language: "ru", goal: "другая цель", events: [{ text: "секрет из браузера" }] }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.toward[0].eventId, "run");
    assert.equal(body.toward[0].title, "Утренняя пробежка 5 км");
    assert.equal(body.away[0].eventId, "late");
    assert.equal(body.cached, false);

    const userText = calls[0]?.body.messages[1].content as string;
    assert.match(userText, /ложиться до полуночи/);
    assert.doesNotMatch(userText, /другая цель|секрет из браузера/);

    const cached = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ language: "ru" }),
    });
    const cachedBody = await cached.json();
    assert.equal(cached.status, 200);
    assert.equal(cachedBody.cached, true);
    assert.equal(calls.length, 1);
  });
});

test("endpoint rate limits a second uncached analysis and hides invalid model output", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  let context: GoalAnalysisContext = {
    hasPremium: true,
    goal: "Первая цель высыпаться",
    events: sampleEvents,
  };
  mockOpenAi();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = {
      userId: "user-1",
      destroy(callback) {
        callback();
      },
    };
    next();
  });
  app.post("/api/goal-analysis/ai", createGoalAnalysisHandler({
    loadUserGoalContext: async () => context,
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const first = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: "ru" }),
    });
    assert.equal(first.status, 200);

    context = { ...context, goal: "Вторая цель читать каждый день" };
    const limited = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: "ru" }),
    });
    const limitedBody = await limited.json();
    assert.equal(limited.status, 429);
    assert.equal(limitedBody.code, "ai_rate_limited");

    resetGoalAiStateForTests();
    globalThis.fetch = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: "not-json" } }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;

    const invalid = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: "ru" }),
    });
    const invalidBody = await invalid.json();
    assert.equal(invalid.status, 502);
    assert.equal(invalidBody.code, "ai_failed");
    assert.equal(invalidBody.message, "AI analysis failed");
    assert.equal(JSON.stringify(invalidBody).includes("not-json"), false);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("empty closer list is valid when the model returns concrete first steps", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  const calls = mockOpenAi({
    summary: "Пока ни одно событие не ведёт к цели бегать по утрам.",
    toward: [],
    away: [{ eventId: "late", explanation: "Сон в три ночи отдаляет от режима, в котором легко вставать на пробежку." }],
    suggestions: ["Сегодня лечь до полуночи и записать это", "Завтра утром выйти на 15 минут"],
  });

  const result = await analyzeGoalWithAi({
    goal: "Бегать по утрам и ложиться до полуночи",
    language: "ru",
    events: selectEventsForAnalysis(sampleEvents),
  });

  assert.deepEqual(result.toward, []);
  assert.equal(result.away[0]?.eventId, "late");
  assert.equal(result.suggestions.length, 2);
  const systemPrompt = calls[0]?.body.messages[0].content as string;
  assert.match(systemPrompt, /toward может быть пустым/);
  assert.match(systemPrompt, /suggestions обязательны/);
  assert.match(systemPrompt, /косвенные связи/);
});

test("unrelated events stay out of the closer list and still require first steps", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  const result = await analyzeGoalWithAi({
    goal: "Бегать по утрам",
    language: "ru",
    events: selectEventsForAnalysis(sampleEvents),
  }, {
    fetchImpl: (async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            summary: "События не связаны с целью.",
            toward: [{ eventId: "not-on-the-graph", explanation: "Этого события нет." }],
            away: [],
            suggestions: ["Надень кроссовки и выйди на 10 минут", "Запиши пробежку отдельным событием"],
          }),
        },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch,
  });

  assert.deepEqual(result.toward, []);
  assert.deepEqual(result.away, []);
  assert.equal(result.suggestions.length, 2);
});

test("empty closer list without next steps is rejected", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = (async () => new Response(JSON.stringify({
    choices: [{
      message: {
        content: JSON.stringify({
          summary: "Ничего не приближает к цели.",
          toward: [],
          away: [{ eventId: "late", explanation: "Поздний сон мешает утренней пробежке." }],
          suggestions: [],
        }),
      },
    }],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;

  await assert.rejects(
    () => analyzeGoalWithAi({
      goal: "Бегать по утрам",
      language: "ru",
      events: selectEventsForAnalysis(sampleEvents),
    }),
    /Next steps are required/,
  );
});

test("analyzeGoalWithAi uses OPENAI_BASE_URL for OpenAI-compatible proxies", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_BASE_URL = "https://api.proxyapi.ru/openai/v1/";
  const calls = mockOpenAi();

  await analyzeGoalWithAi({
    goal: "Бегать по утрам",
    language: "ru",
    events: selectEventsForAnalysis(sampleEvents),
  });

  assert.equal(calls[0]?.url, "https://api.proxyapi.ru/openai/v1/chat/completions");
});

test("no events skips the model", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error("fetch should not run");
  }) as typeof fetch;

  await withHandler({
    hasPremium: true,
    goal: "Бегать по утрам",
    events: [],
  }, async (baseUrl) => {
    const response = await httpFetch(`${baseUrl}/api/goal-analysis/ai`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ language: "ru" }),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.code, "events_required");
    assert.equal(called, false);
  });
});
