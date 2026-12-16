import assert from "node:assert/strict";
import test from "node:test";
import { buildLifeCandles, type ChartEvent, type ChartPoint, type ChartWeights } from "./chartCandles.ts";

const weights: ChartWeights = { mental: 1, physical: 1, moral: 1, financial: 1 };

function point(time: number, value: number): ChartPoint {
  return { time, mental: value, physical: value, moral: value, financial: value };
}

function event(time: number, id: string, type: "positive" | "negative", text: string, mental: number): ChartEvent {
  return {
    id,
    time,
    type,
    text,
    impact: { mental, physical: 0, moral: 0, financial: 0 },
  };
}

test("no events stay a flat zero series with no invented volume", () => {
  const series = buildLifeCandles({
    points: [point(1_700_000_000, 0)],
    events: [],
    timeframe: "1M",
    weights,
    now: 1_700_000_000,
  });

  assert.equal(series.emptyReason, "no-events");
  assert.equal(series.candles.length, 2);
  assert.ok(series.candles.every((candle) => candle.open === 0 && candle.high === 0 && candle.low === 0 && candle.close === 0 && candle.volume === 0));
});

test("candles use the real open high low close and do not invent wicks", () => {
  const start = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(start, 0), point(start + 10, 10), point(start + 20, 4)],
    events: [
      event(start + 10, "run", "positive", "Пробежка", 10),
      event(start + 20, "sleep", "negative", "Поздний сон", -6),
    ],
    timeframe: "1D",
    weights,
    now: start + 20,
  });

  assert.equal(series.emptyReason, "none");
  assert.equal(series.candles.length, 1);
  const candle = series.candles[0];
  assert.equal(candle.open, 0);
  assert.equal(candle.high, 10);
  assert.equal(candle.low, 0);
  assert.equal(candle.close, 4);
  assert.equal(candle.volume, 2);
  assert.deepEqual(candle.events.map((item) => item.id), ["run", "sleep"]);
});

test("hour buckets split a day and four-hour buckets merge them", () => {
  const start = 1_700_000_000;
  const points = [point(start, 0)];
  for (let hour = 1; hour <= 8; hour += 1) {
    points.push(point(start + hour * 60 * 60, hour));
  }

  const day = buildLifeCandles({ points, events: [], timeframe: "1D", weights, now: start + 8 * 60 * 60 });
  const week = buildLifeCandles({ points, events: [], timeframe: "1W", weights, now: start + 8 * 60 * 60 });

  assert.ok(day.candles.length > week.candles.length);
  assert.ok(day.candles.every((candle) => candle.volume === 0));
  assert.equal(day.candles[0].close <= day.candles[day.candles.length - 1].close, true);
  const last = day.candles[day.candles.length - 1];
  assert.equal(last.close, 8);
  assert.equal(last.high, 8);
});

test("a one-day range keeps the carried value but does not draw older candles", () => {
  const now = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(now - 3 * 24 * 60 * 60, 9), point(now - 100, 3)],
    events: [event(now - 100, "today", "positive", "Запись", 3)],
    timeframe: "1D",
    weights,
    now,
  });

  assert.equal(series.candles.length, 1);
  assert.equal(series.candles[0].open, 9);
  assert.equal(series.candles[0].close, 3);
  assert.equal(series.candles[0].volume, 1);
});

test("an empty selected range stays empty instead of inventing prices", () => {
  const now = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(now - 10 * 24 * 60 * 60, 4)],
    events: [event(now - 10 * 24 * 60 * 60, "old", "positive", "Старое", 4)],
    timeframe: "1D",
    weights,
    now,
  });

  assert.equal(series.emptyReason, "outside-range");
  assert.equal(series.candles.length, 0);
});

test("daily and weekly ranges pick different buckets", () => {
  const start = 1_700_000_000;
  const points = [point(start, 1), point(start + 2 * 24 * 60 * 60, 4), point(start + 10 * 24 * 60 * 60, 6)];
  const month = buildLifeCandles({ points, events: [], timeframe: "3M", weights, now: start + 10 * 24 * 60 * 60 });
  const year = buildLifeCandles({ points, events: [], timeframe: "1Y", weights, now: start + 10 * 24 * 60 * 60 });

  assert.equal(month.candles.length, 3);
  assert.ok(year.candles.length < month.candles.length);
  assert.equal(month.candles[1].open, 1);
  assert.equal(month.candles[1].close, 4);
});
