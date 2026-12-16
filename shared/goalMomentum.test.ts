import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGoalMomentum, eventsInRecentWindow, GOAL_WINDOW_SECONDS, momentumFromAnalysis } from "./goalMomentum.ts";
import { QUICK_EVENT_PRESETS } from "./quickEvents.ts";
import { loginUserSchema, registerUserSchema } from "./schema.ts";

test("goal momentum is empty without directional events", () => {
  assert.deepEqual(computeGoalMomentum(null), {
    percent: 0,
    toward: 0,
    away: 0,
    neutral: 0,
    directional: 0,
    tone: "empty",
  });
  assert.equal(momentumFromAnalysis(null).tone, "empty");
});

test("goal momentum is the share of events that move toward the goal", () => {
  const forward = computeGoalMomentum({ toward: 3, away: 1, neutral: 4 });
  assert.equal(forward.percent, 75);
  assert.equal(forward.tone, "forward");
  assert.equal(forward.directional, 4);

  const back = computeGoalMomentum({ toward: 1, away: 3, neutral: 0 });
  assert.equal(back.percent, 25);
  assert.equal(back.tone, "back");

  const flat = computeGoalMomentum({ toward: 2, away: 2, neutral: 1 });
  assert.equal(flat.percent, 50);
  assert.equal(flat.tone, "flat");
});

test("neutral-only events do not pretend to be progress", () => {
  const momentum = momentumFromAnalysis({
    towardEntries: [],
    awayEntries: [],
    neutralEntries: [{ id: "a" }, { id: "b" }],
  });

  assert.equal(momentum.percent, 50);
  assert.equal(momentum.tone, "flat");
  assert.equal(momentum.neutral, 2);
});

test("recent window keeps the last 30 days", () => {
  const now = 1_700_000_000;
  const events = [
    { time: now - GOAL_WINDOW_SECONDS - 1, id: "old" },
    { time: now - GOAL_WINDOW_SECONDS, id: "edge" },
    { time: now, id: "now" },
    { time: Number.NaN, id: "bad" },
  ];

  assert.deepEqual(
    eventsInRecentWindow(events, now).map((event) => event.id),
    ["edge", "now"],
  );
});

test("quick events stay inside the impact limits the API accepts", () => {
  const ids = new Set<string>();
  for (const preset of QUICK_EVENT_PRESETS) {
    assert.equal(ids.has(preset.id), false);
    ids.add(preset.id);
    assert.ok(preset.text.ru.trim().length > 0);
    assert.ok(preset.text.en.trim().length > 0);
    assert.ok(preset.text.ru.length <= 500);
    for (const value of Object.values(preset.impact)) {
      assert.equal(Number.isInteger(value), true);
      assert.ok(value >= -100 && value <= 100);
    }
  }
});

test("auth schemas reject oversized passwords and trim email", () => {
  const huge = "x".repeat(201);
  assert.equal(loginUserSchema.safeParse({ email: "  user@example.com  ", password: "secret" }).success, true);
  assert.equal(loginUserSchema.safeParse({ email: "user@example.com", password: huge }).success, false);
  assert.equal(registerUserSchema.safeParse({ email: "user@example.com", password: "short" }).success, false);
  assert.equal(registerUserSchema.safeParse({ email: "user@example.com", password: "long-enough" }).success, true);
  assert.equal(registerUserSchema.safeParse({ email: "user@example.com", password: huge }).success, false);

  const parsed = loginUserSchema.parse({ email: "  user@example.com  ", password: "secret" });
  assert.equal(parsed.email, "user@example.com");
});
