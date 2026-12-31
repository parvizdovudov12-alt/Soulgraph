import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateActionAgainstGoal,
  fallbackActionEvaluation,
} from "./actionGoalAi";
import {
  buildFallbackPeriodAnalysis,
  buildPeriodChartStats,
  clearPeriodAnalysisCache,
  resolveEventDirectionAndScore,
  runPeriodChartAnalysis,
  type PeriodChartEvent,
} from "./periodChartAi";

function makeEvent(overrides: Partial<PeriodChartEvent> = {}): PeriodChartEvent {
  return {
    id: overrides.id ?? "ev-1",
    time: overrides.time ?? 1767100000,
    type: overrides.type ?? "positive",
    text: overrides.text ?? "Тренировка",
    impactMental: overrides.impactMental ?? 1,
    impactPhysical: overrides.impactPhysical ?? 2,
    impactMoral: overrides.impactMoral ?? 0,
    impactFinancial: overrides.impactFinancial ?? 0,
    goalDirection: overrides.goalDirection ?? null,
    goalScore: overrides.goalScore ?? null,
    goalAdvice: overrides.goalAdvice ?? null,
    goalEvaluatedFor: overrides.goalEvaluatedFor ?? null,
  };
}

test("fallbackActionEvaluation maps negative to away and positive to toward", () => {
  const neg = fallbackActionEvaluation("negative", "Доделать соулграф");
  assert.equal(neg.direction, "away");
  assert.ok(neg.score < 0);

  const pos = fallbackActionEvaluation("positive", "Доделать соулграф");
  assert.equal(pos.direction, "toward");
  assert.ok(pos.score > 0);
});

test("evaluateActionAgainstGoal parses AI JSON and enforces direction/score sign", async () => {
  const mockFetch = (async () => ({
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({
              direction: "away",
              score: 5, // inconsistent sign from model must be corrected to negative
              advice: "Закрой источник срыва и вернись к спокойному ритму.",
            }),
          },
        },
      ],
    }),
  })) as unknown as typeof fetch;

  const res = await evaluateActionAgainstGoal(
    {
      goal: "Доделать соулграф",
      actionText: "Перешел границы",
      userType: "negative",
      impact: { mental: -7, physical: -7, moral: -6, financial: -5 },
      language: "ru",
    },
    { fetchImpl: mockFetch, apiKey: "test-key", baseUrl: "https://api.example.invalid/v1" },
  );

  assert.ok(res);
  assert.equal(res.direction, "away");
  assert.equal(res.score, -5);
  assert.equal(res.evaluatedFor, "Доделать соулграф");
  assert.match(res.advice, /ритм/);
});

test("resolveEventDirectionAndScore uses stored AI score for matching goal and falls back to sign otherwise", () => {
  const aiScored = makeEvent({
    type: "positive",
    goalDirection: "toward",
    goalScore: 7,
    goalEvaluatedFor: "Доделать соулграф",
  });
  const resolved = resolveEventDirectionAndScore(aiScored, "Доделать соулграф");
  assert.equal(resolved.direction, "toward");
  assert.equal(resolved.score, 7);
  assert.equal(resolved.aiScored, true);

  // Different goal -> falls back to sign
  const otherGoal = resolveEventDirectionAndScore(aiScored, "Другая цель");
  assert.equal(otherGoal.aiScored, false);
  assert.equal(otherGoal.direction, "toward");

  // Unscored negative event -> away
  const unscoredNeg = makeEvent({
    type: "negative",
    text: "Перешел границы",
    impactMental: -7,
  });
  const resolvedNeg = resolveEventDirectionAndScore(unscoredNeg, "Доделать соулграф");
  assert.equal(resolvedNeg.direction, "away");
  assert.ok(resolvedNeg.score < 0);
});

test("runPeriodChartAnalysis caches per goal+timeframe+events and never outputs template headings", async () => {
  clearPeriodAnalysisCache();
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                analysis: "За последний день кривая резко просела после срыва ритма, но затем начала выравниваться. Сейчас тебя тянет назад потеря самообладания — зафиксируй спокойный вечерний режим и сделай один сильный шаг по продукту.",
              }),
            },
          },
        ],
      }),
    };
  }) as unknown as typeof fetch;

  const events: PeriodChartEvent[] = [
    makeEvent({ id: "e1", time: 1767100000, type: "negative", text: "Перешел границы", impactMental: -7, goalDirection: "away", goalScore: -7, goalEvaluatedFor: "Доделать соулграф" }),
    makeEvent({ id: "e2", time: 1767110000, type: "positive", text: "Прочитал книги", impactMental: 1, goalDirection: "toward", goalScore: 3, goalEvaluatedFor: "Доделать соулграф" }),
  ];

  const first = await runPeriodChartAnalysis({
    userId: "u1",
    goal: "Доделать соулграф",
    events,
    timeframe: "1D",
    language: "ru",
    options: { fetchImpl: mockFetch, apiKey: "test-key", baseUrl: "https://api.example.invalid/v1" },
  });
  assert.equal(first.source, "ai");
  assert.equal(first.cached, false);
  assert.equal(calls, 1);
  assert.doesNotMatch(first.analysis, /Перешел границы|Прочитал книги|ПРИБЛИЖАЕТ|ОТДАЛЯЕТ|Курс по цели положительный/);

  const second = await runPeriodChartAnalysis({
    userId: "u1",
    goal: "Доделать соулграф",
    events,
    timeframe: "1D",
    language: "ru",
    options: { fetchImpl: mockFetch, apiKey: "test-key", baseUrl: "https://api.example.invalid/v1" },
  });
  assert.equal(second.cached, true);
  assert.equal(calls, 1);
});

test("buildFallbackPeriodAnalysis returns natural prose without event names", () => {
  const events: PeriodChartEvent[] = [
    makeEvent({ id: "e1", time: 1767100000, type: "negative", text: "Перешел границы", impactMental: -7, impactPhysical: -7 }),
    makeEvent({ id: "e2", time: 1767110000, type: "positive", text: "Прочитал книги", impactMental: 1 }),
  ];
  const stats = buildPeriodChartStats(events, "1D", "Доделать соулграф");
  const text = buildFallbackPeriodAnalysis("Доделать соулграф", stats, "ru");
  assert.ok(text.length > 60);
  assert.doesNotMatch(text, /Перешел границы|Прочитал книги|ПРИБЛИЖАЕТ|ОТДАЛЯЕТ|Курс по цели положительный/);
});
