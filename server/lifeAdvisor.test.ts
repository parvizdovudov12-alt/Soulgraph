import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "node:test";
import express from "express";
import { createLifeAdvisorHandlers, type LifeAdvisorContext } from "./lifeAdvisorHandler";

const originalXai = process.env.XAI_API_KEY;
const originalGrok = process.env.GROK_API_KEY;
const originalOpenAi = process.env.OPENAI_API_KEY;
const originalFetch = globalThis.fetch;
const httpFetch = originalFetch;

const sampleContext: LifeAdvisorContext = {
  profile: { goal: "Бегать 4 часа в неделю", createdAt: "2026-12-01" },
  events: [
    {
      id: "run",
      time: Date.UTC(2026, 11, 19, 4, 20) / 1000,
      type: "positive",
      text: "Тренировка 40 минут",
      impactMental: 3,
      impactPhysical: 10,
      impactMoral: 0,
      impactFinancial: 0,
    },
    {
      id: "work",
      time: Date.UTC(2026, 11, 19, 8, 0) / 1000,
      type: "positive",
      text: "Глубокая работа 3 часа",
      impactMental: 8,
      impactPhysical: 0,
      impactMoral: 0,
      impactFinancial: 4,
    },
    {
      id: "late",
      time: Date.UTC(2026, 11, 18, 21, 40) / 1000,
      type: "negative",
      text: "Поздний сон",
      impactMental: -3,
      impactPhysical: -5,
      impactMoral: 0,
      impactFinancial: 0,
    },
  ],
  tasks: [],
};

function restoreEnv() {
  if (originalXai === undefined) delete process.env.XAI_API_KEY;
  else process.env.XAI_API_KEY = originalXai;
  if (originalGrok === undefined) delete process.env.GROK_API_KEY;
  else process.env.GROK_API_KEY = originalGrok;
  if (originalOpenAi === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenAi;
  globalThis.fetch = originalFetch;
}

afterEach(() => {
  restoreEnv();
});

async function withHandlers(context: LifeAdvisorContext, run: (baseUrl: string) => Promise<void>) {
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
  const handlers = createLifeAdvisorHandlers({
    loadUserAdvisorContext: async () => context,
  });
  app.post("/api/life-advisor/analyze", handlers.analyze);
  app.post("/api/life-advisor/ask", handlers.ask);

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

test("analyze works without any LLM key and uses stored journal data", async () => {
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.OPENAI_API_KEY;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error("LLM fetch should not run");
  }) as typeof fetch;

  await withHandlers(sampleContext, async (baseUrl) => {
    const anonymous = await httpFetch(`${baseUrl}/api/life-advisor/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ today: "2026-12-19" }),
    });
    assert.equal(anonymous.status, 401);

    const response = await httpFetch(`${baseUrl}/api/life-advisor/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({
        today: "2026-12-19",
        timezoneOffsetMinutes: -180,
        language: "ru",
        events: [{ text: "секрет из браузера" }],
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.source, "engine");
    assert.equal(body.enhanced, false);
    assert.equal(typeof body.analysis.headline, "string");
    assert.equal(typeof body.analysis.summary, "string");
    assert.ok(Array.isArray(body.analysis.closer));
    assert.ok(Array.isArray(body.analysis.further));
    assert.ok(Array.isArray(body.analysis.attention));
    assert.ok(Array.isArray(body.analysis.strengths));
    assert.ok(Array.isArray(body.analysis.weaknesses));
    assert.ok(body.analysis.closer.length > 0);
    assert.ok(body.analysis.further.some((item: { title: string }) => /сон/i.test(item.title)));
    assert.equal(body.snapshot.eventCount, 3);
    assert.equal(called, false);
    assert.doesNotMatch(JSON.stringify(body), /секрет из браузера/);
  });
});

test("ask answers from the journal and rejects an empty question", async () => {
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.OPENAI_API_KEY;

  await withHandlers(sampleContext, async (baseUrl) => {
    const missing = await httpFetch(`${baseUrl}/api/life-advisor/ask`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ today: "2026-12-19", question: "   " }),
    });
    assert.equal(missing.status, 400);

    const response = await httpFetch(`${baseUrl}/api/life-advisor/ask`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({
        today: "2026-12-19",
        timezoneOffsetMinutes: -180,
        question: "Как обстоят дела со спортом?",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.source, "engine");
    assert.match(body.reply.answer, /спорт|тренир/i);
    assert.match(body.reply.answer, /Бегать|цел|сил/i);
  });
});

test("LLM enhancement falls back to the local engine on error", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;
  globalThis.fetch = (async () => new Response("nope", { status: 500 })) as typeof fetch;

  await withHandlers(sampleContext, async (baseUrl) => {
    const response = await httpFetch(`${baseUrl}/api/life-advisor/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ today: "2026-12-19", timezoneOffsetMinutes: -180, language: "ru" }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.source, "engine");
    assert.equal(body.enhanced, false);
    assert.equal(typeof body.analysis.headline, "string");
    assert.ok(body.analysis.attention.length > 0);
  });
});

test("empty journal still returns the engine empty-state analysis", async () => {
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.OPENAI_API_KEY;

  await withHandlers({ profile: null, events: [], tasks: [] }, async (baseUrl) => {
    const response = await httpFetch(`${baseUrl}/api/life-advisor/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "user-1" },
      body: JSON.stringify({ today: "2026-12-19", language: "ru" }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.snapshot.eventCount, 0);
    assert.match(body.analysis.headline, /мало данных/i);
    assert.ok(body.analysis.closer.length > 0);
    assert.ok(body.analysis.strengths.length > 0);
  });
});
