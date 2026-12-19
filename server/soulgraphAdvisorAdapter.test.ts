import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeLifeGraph, askAdvisor, prepareSnapshot } from "./ai-advisor";
import {
  classifyAdvisorCategory,
  energyScoreFromEvent,
  hintQuestionForEngine,
  mapSoulgraphToAdvisorInput,
  parseDurationMinutes,
  parseGoalTarget,
} from "./soulgraphAdvisorAdapter";

const today = "2026-12-19";

test("maps Soulgraph events into advisor actions using real timestamps, text and scores", () => {
  const input = mapSoulgraphToAdvisorInput({
    today,
    timezoneOffsetMinutes: -180,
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
        id: "late",
        time: Date.UTC(2026, 11, 18, 22, 10) / 1000,
        type: "negative",
        text: "Поздний сон",
        impactMental: -4,
        impactPhysical: -6,
        impactMoral: 0,
        impactFinancial: 0,
      },
    ],
    profile: { goal: "Бегать 4 часа в неделю", createdAt: "2026-12-01" },
    tasks: [
      {
        id: "read",
        text: "Прочитать 20 страниц",
        impact: { mental: 4, physical: 0, moral: 0, financial: 0 },
        completedDates: ["2026-12-18", "2026-12-19"],
        createdAt: "2026-12-10",
      },
    ],
  });

  assert.equal(input.actions.length, 2);
  assert.equal(input.actions[0]?.categoryId, "sport");
  assert.equal(input.actions[0]?.occurredOn, "2026-12-19");
  assert.equal(input.actions[0]?.startTime, "07:20");
  assert.equal(input.actions[0]?.durationMinutes, 40);
  assert.ok((input.actions[0]?.energyScore ?? 0) >= 4);
  assert.equal(input.actions[1]?.categoryId, "rest");
  assert.equal(input.actions[1]?.occurredOn, "2026-12-19");
  assert.ok((input.actions[1]?.energyScore ?? 5) <= 3);

  const profileGoal = input.goals.find((goal) => goal.id === "profile-goal");
  assert.equal(profileGoal?.targetType, "weekly_hours");
  assert.equal(profileGoal?.targetValue, 4);
  assert.equal(profileGoal?.categoryId, "sport");

  const taskGoal = input.goals.find((goal) => goal.id === "task:read");
  assert.equal(taskGoal?.targetType, "count");
  assert.equal(input.progressLogs?.filter((log) => log.goalId === "task:read").length, 2);
});

test("empty journals stay empty and still produce a grounded engine analysis", async () => {
  const input = mapSoulgraphToAdvisorInput({
    today,
    events: [],
    tasks: [],
    profile: { goal: null },
  });

  assert.equal(input.actions.length, 0);
  const snapshot = prepareSnapshot(input);
  assert.equal(snapshot.actionCount, 0);

  const analyzed = await analyzeLifeGraph(input, { enableLlm: false });
  assert.equal(analyzed.analysis.source, "engine");
  assert.match(analyzed.analysis.headline, /мало данных/i);

  const asked = await askAdvisor({ ...input, question: "Как дела со спортом?" }, { enableLlm: false });
  assert.match(asked.reply.answer, /нет действий/i);
});

test("classifies spheres from keywords first and impact scores second", () => {
  assert.equal(classifyAdvisorCategory("Глубокая работа", { mental: 8, physical: 0, moral: 0, financial: 4 }), "work");
  assert.equal(classifyAdvisorCategory("Время с близкими", { mental: 2, physical: 0, moral: 8, financial: 0 }), "family");
  assert.equal(classifyAdvisorCategory("Случайная запись", { mental: 0, physical: 9, moral: 1, financial: 0 }), "sport");
  assert.equal(classifyAdvisorCategory("Нейтральный день", { mental: 0, physical: 0, moral: 0, financial: 0 }), "personal");
});

test("energy and duration stay tied to stored event fields", () => {
  assert.equal(parseDurationMinutes("Учёба 2 часа"), 120);
  assert.equal(parseDurationMinutes("Пробежка"), null);
  assert.equal(energyScoreFromEvent({ type: "positive", impactMental: 0, impactPhysical: 0, impactMoral: 0, impactFinancial: 0 }), 4);
  assert.equal(energyScoreFromEvent({ type: "negative", impactMental: 0, impactPhysical: 0, impactMoral: 0, impactFinancial: 0 }), 2);
  assert.ok(energyScoreFromEvent({ type: "negative", impactMental: -8, impactPhysical: -8, impactMoral: 0, impactFinancial: 0 }) <= 2);
});

test("parses numeric goal targets and keeps a weekly count when the goal is free text", () => {
  assert.deepEqual(parseGoalTarget("4 часа спорта в неделю"), { targetType: "weekly_hours", targetValue: 4, deadline: null });
  assert.deepEqual(parseGoalTarget("Бегать 4 часа в неделю"), { targetType: "weekly_hours", targetValue: 4, deadline: null });
  assert.deepEqual(parseGoalTarget("Пробежать 20 часов"), { targetType: "total_hours", targetValue: 20, deadline: null });
  assert.deepEqual(parseGoalTarget("Сделать 12 тренировок раз"), { targetType: "count", targetValue: 12, deadline: null });
  assert.equal(parseGoalTarget("Стать спокойнее").targetType, "count");
  assert.equal(parseGoalTarget("Стать спокойнее").targetValue, 7);
});

test("english questions get russian topic hints for the local engine", () => {
  assert.match(hintQuestionForEngine("How is my sport this week?"), /спорт/);
  assert.equal(hintQuestionForEngine("Как обстоят дела со спортом?"), "Как обстоят дела со спортом?");
});
